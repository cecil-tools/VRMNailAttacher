#!/usr/bin/env python3
"""
Gemini Tasks 連動 定期監視ランナースクリプト（VRMNailAttacher）

tasks/README.md および .agents/skills/gemini-tasks-sync/SKILL.md の仕様に従い、
多重起動防止ロック・事前ヘルスチェック・一時 git worktree 隔離・ログ保存を行いながら
Antigravity CLI (`agy -p`) を安全に起動します。

外部パッケージ不要（Python 3 標準ライブラリのみ）。
.env / .env.key には一切アクセスしません。
"""

from __future__ import annotations

import argparse
import fcntl
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

JST = timezone(timedelta(hours=9))
SPREADSHEET_ID = "1djuftSRE3BKV3Mx43btpW_6Vcqr71QCnNg9s1F-Q3Ww"

SCRIPT_DIR = Path(__file__).resolve().parent
TASKS_DIR = SCRIPT_DIR.parent
REPO_ROOT = TASKS_DIR.parent
LOGS_DIR = TASKS_DIR / "logs"
TRIPO_OUT_DIR = TASKS_DIR / "tripo3d"
WORKTREE_BASE_DIR = TASKS_DIR / ".worktree"
LOCK_FILE = TASKS_DIR / ".monitor.lock"
PROMPT_TEMPLATE_PATH = SCRIPT_DIR / "monitor_prompt.md"
PERMISSIONS_JSON_PATH = SCRIPT_DIR / "agy_permissions.json"
SKILL_PATH = REPO_ROOT / ".agents" / "skills" / "gemini-tasks-sync" / "SKILL.md"


class MonitorLogger:
    """標準出力とログファイルの両方へタイムスタンプ付きで記録する簡易ロガー。"""

    def __init__(self, log_path: Path) -> None:
        self.log_path = log_path
        self.log_path.parent.mkdir(parents=True, exist_ok=True)
        self._fp = log_path.open("a", encoding="utf-8")

    def log(self, level: str, message: str) -> None:
        ts = datetime.now(JST).strftime("%Y-%m-%d %H:%M:%S+09:00")
        line = f"[{ts}] [{level}] {message}"
        print(line, flush=True)
        self._fp.write(line + "\n")
        self._fp.flush()

    def write_raw(self, header: str, content: str) -> None:
        self._fp.write(f"\n===== {header} =====\n")
        self._fp.write(content)
        if not content.endswith("\n"):
            self._fp.write("\n")
        self._fp.flush()

    def close(self) -> None:
        self._fp.close()


def run_cmd(
    cmd: list[str],
    cwd: Optional[Path] = None,
    timeout: int = 120,
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd,
        cwd=str(cwd or REPO_ROOT),
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


def acquire_lock(lock_path: Path) -> Optional[Any]:
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    fp = lock_path.open("a+", encoding="utf-8")
    try:
        fcntl.flock(fp.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        fp.close()
        return None
    fp.seek(0)
    fp.truncate()
    fp.write(f"pid={os.getpid()} started_at={datetime.now(JST).isoformat()}\n")
    fp.flush()
    return fp


def release_lock(fp: Any) -> None:
    try:
        fcntl.flock(fp.fileno(), fcntl.LOCK_UN)
    finally:
        fp.close()


def rotate_logs(logs_dir: Path, keep: int) -> None:
    if keep <= 0:
        return
    log_files = sorted(
        logs_dir.glob("monitor-*.log"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    for old_file in log_files[keep:]:
        try:
            old_file.unlink()
        except OSError:
            pass


def send_macos_notification(title: str, message: str) -> None:
    if sys.platform != "darwin" or not shutil.which("osascript"):
        return
    safe_title = title.replace("\\", "\\\\").replace('"', '\\"')
    safe_msg = message.replace("\\", "\\\\").replace('"', '\\"')
    script = f'display notification "{safe_msg}" with title "{safe_title}"'
    try:
        subprocess.run(
            ["osascript", "-e", script],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
    except Exception:
        pass


def preflight_checks(args: argparse.Namespace, logger: MonitorLogger) -> list[str]:
    """必須ファイル・バイナリ・認証の事前検証を行う。問題点リストを返す。"""
    errors: list[str] = []

    if not REPO_ROOT.exists() or not (REPO_ROOT / ".git").exists():
        errors.append(f"リポジトリが見つかりません（外付けボリューム未マウント等）: {REPO_ROOT}")
        return errors

    for path_label, path in [
        ("プロンプトテンプレート", PROMPT_TEMPLATE_PATH),
        ("ワークスペーススキル", SKILL_PATH),
    ]:
        if not path.exists():
            errors.append(f"{path_label}が見つかりません: {path}")

    if args.permission_mode == "settings" and not PERMISSIONS_JSON_PATH.exists():
        errors.append(f"権限設定ファイルが見つかりません: {PERMISSIONS_JSON_PATH}")

    # 必須バイナリ確認
    required_bins = ["agy", "git"]
    if args.flow in ("all", "improve") and not args.check_only:
        required_bins.append("gh")
    if args.flow in ("all", "tripo") and not args.check_only:
        required_bins.append("tripo")

    for binary in required_bins:
        resolved = shutil.which(binary)
        if not resolved:
            errors.append(f"必須コマンド `{binary}` が PATH に見つかりません。")
        else:
            logger.log("INFO", f"コマンド確認 OK: {binary} -> {resolved}")

    # Google Sheets 公式 MCP サーバー登録・有効化確認
    if shutil.which("agy"):
        mcp_res = run_cmd(["agy", "mcp", "list"], timeout=30)
        mcp_out = (mcp_res.stdout + "\n" + mcp_res.stderr).strip()
        logger.write_raw("agy mcp list", mcp_out)
        has_sheets_mcp = any(
            "google-sheets" in ln.lower() and "enabled" in ln.lower()
            for ln in mcp_out.splitlines()
        )
        if not has_sheets_mcp:
            # フォールバック: ~/.gemini/config/mcp_config.json の定義を確認
            mcp_cfg_path = Path.home() / ".gemini" / "config" / "mcp_config.json"
            mcp_cfg_ok = False
            if mcp_cfg_path.exists():
                try:
                    cfg_data = json.loads(mcp_cfg_path.read_text(encoding="utf-8"))
                    gs_cfg = cfg_data.get("mcpServers", {}).get("google-sheets", {})
                    if gs_cfg and not gs_cfg.get("disabled", False):
                        mcp_cfg_ok = True
                except Exception:
                    mcp_cfg_ok = False
            if mcp_cfg_ok:
                logger.log("INFO", f"Google Sheets MCP サーバー確認 OK: {mcp_cfg_path}")
            else:
                errors.append(
                    "Google Sheets 公式 MCP サーバー（google-sheets）が未設定または無効です。"
                    "~/.gemini/config/mcp_config.json で https://sheetsmcp.googleapis.com/mcp/v1 を有効化してください。"
                )
        else:
            logger.log("INFO", "Google Sheets MCP サーバー確認 OK（agy mcp list）")

    # GitHub CLI 認証確認（フロー 2 有効かつ check-only でない場合）
    if args.flow in ("all", "improve") and not args.check_only and shutil.which("gh"):
        gh_res = run_cmd(["gh", "auth", "status"], timeout=30)
        logger.write_raw("gh auth status", gh_res.stdout + "\n" + gh_res.stderr)
        if gh_res.returncode != 0:
            errors.append("`gh auth status` が失敗しました。GitHub CLI にログインしてください。")
        else:
            logger.log("INFO", "GitHub CLI 認証確認 OK")

    # --no-worktree かつフロー 2 有効時はメイン作業ツリーがクリーンであること
    if (
        args.flow in ("all", "improve")
        and args.no_worktree
        and not args.check_only
        and not args.dry_run
    ):
        st_res = run_cmd(["git", "status", "--porcelain"], timeout=30)
        if st_res.stdout.strip():
            errors.append(
                "`--no-worktree` 指定時に未コミット変更が検出されました。"
                "安全のため worktree モード（既定）で実行するか、変更をコミットしてください。"
            )

    # Tripo CLI 診断（フロー 3 有効かつ check-only でない場合）
    if args.flow in ("all", "tripo") and not args.check_only and shutil.which("tripo"):
        doc_res = run_cmd(["tripo", "doctor"], timeout=60)
        logger.write_raw("tripo doctor", doc_res.stdout + "\n" + doc_res.stderr)
        if doc_res.returncode != 0:
            errors.append(f"`tripo doctor` が失敗しました（終了コード {doc_res.returncode}）。")
        else:
            logger.log("INFO", "Tripo CLI 診断 OK")

        bal_res = run_cmd(["tripo", "balance"], timeout=60)
        logger.write_raw("tripo balance", bal_res.stdout + "\n" + bal_res.stderr)
        if bal_res.returncode != 0:
            errors.append(f"`tripo balance` が失敗しました（終了コード {bal_res.returncode}）。")
        else:
            first_line = next(
                (ln.strip() for ln in bal_res.stdout.splitlines() if ln.strip()),
                "OK",
            )
            logger.log("INFO", f"Tripo クレジット残高確認 OK: {first_line}")

    return errors


def create_worktree(run_id: str, logger: MonitorLogger) -> Path:
    WORKTREE_BASE_DIR.mkdir(parents=True, exist_ok=True)
    wt_path = WORKTREE_BASE_DIR / f"run-{run_id}"

    logger.log("INFO", "origin/main を最新化しています...")
    fetch_res = run_cmd(["git", "fetch", "origin", "main"], timeout=120)
    logger.write_raw("git fetch origin main", fetch_res.stdout + "\n" + fetch_res.stderr)
    if fetch_res.returncode != 0:
        raise RuntimeError(f"`git fetch origin main` に失敗しました: {fetch_res.stderr.strip()}")

    logger.log("INFO", f"隔離用 git worktree を作成します: {wt_path}")
    add_res = run_cmd(
        ["git", "worktree", "add", "--detach", str(wt_path), "origin/main"],
        timeout=120,
    )
    logger.write_raw("git worktree add", add_res.stdout + "\n" + add_res.stderr)
    if add_res.returncode != 0:
        raise RuntimeError(f"`git worktree add` に失敗しました: {add_res.stderr.strip()}")

    return wt_path


def cleanup_worktree(wt_path: Path, logger: MonitorLogger) -> None:
    if not wt_path.exists():
        run_cmd(["git", "worktree", "prune"], timeout=60)
        return
    logger.log("INFO", f"一時 git worktree を削除します: {wt_path}")
    rm_res = run_cmd(["git", "worktree", "remove", "--force", str(wt_path)], timeout=120)
    logger.write_raw("git worktree remove", rm_res.stdout + "\n" + rm_res.stderr)
    if rm_res.returncode != 0 and wt_path.exists():
        shutil.rmtree(wt_path, ignore_errors=True)
    run_cmd(["git", "worktree", "prune"], timeout=60)


def render_prompt(
    args: argparse.Namespace,
    run_id: str,
    run_at: str,
    worktree_path: Optional[Path],
) -> str:
    template = PROMPT_TEMPLATE_PATH.read_text(encoding="utf-8")

    tripo_model_instruction = (
        f"`--model {args.tripo_model}` を明示指定"
        if args.tripo_model
        else "既定（シート指定がなければ `tripo-p2` または要件に応じたモデルを選択し、`--dry-run --json` でコスト確認）"
    )

    if args.check_only:
        worktree_instruction = "使用しない（読み取り専用チェックモードのためコード変更禁止）"
        execution_mode_instruction = (
            "**読み取り専用チェックモード（`--check-only`）**: "
            "スプレッドシート 2 シートを `google-sheets` MCP サーバーの `get_values` ツールのみで読み込み、"
            "未処理行の件数と概要を抽出して JSON サマリーを出力すること。"
            "ファイルの変更・ブランチ作成・PR 作成・`tripo make` 実行・"
            "`update_values` 等のシート書き込み系 MCP ツールは一切実行しないこと。"
        )
    elif worktree_path is not None:
        worktree_instruction = (
            f"`{worktree_path}`（フロー 2 のコード変更・`npm` 検証・コミット・PR 作成は必ずこのディレクトリ内で実施し、"
            f"メイン作業ディレクトリ `{REPO_ROOT}/app` は一切変更しないこと）"
        )
        execution_mode_instruction = "通常監視実行（未処理行があれば上限の範囲内で処理し、シートへ結果を書き戻す）"
    else:
        worktree_instruction = f"`{REPO_ROOT}`（メイン作業ディレクトリを直接使用）"
        execution_mode_instruction = "通常監視実行（未処理行があれば上限の範囲内で処理し、シートへ結果を書き戻す）"

    return template.format(
        run_id=run_id,
        run_at=run_at,
        spreadsheet_id=SPREADSHEET_ID,
        flow=args.flow,
        max_prs=args.max_prs,
        max_tripo=args.max_tripo,
        tripo_model_instruction=tripo_model_instruction,
        tripo_out_dir=str(TRIPO_OUT_DIR),
        worktree_instruction=worktree_instruction,
        execution_mode_instruction=execution_mode_instruction,
    )


def build_agy_command(args: argparse.Namespace, prompt: str) -> list[str]:
    cmd = [
        "agy",
        "-p",
        prompt,
        "--output-format",
        "json",
        "--print-timeout",
        f"{args.timeout}s",
    ]
    if args.model:
        cmd.extend(["--model", args.model])
    if args.effort:
        cmd.extend(["--effort", args.effort])

    if args.permission_mode == "auto":
        cmd.extend(["--mode", "auto"])
    else:
        cmd.extend(["--settings", str(PERMISSIONS_JSON_PATH)])
    return cmd


def extract_agent_summary(stdout_text: str) -> Optional[dict[str, Any]]:
    """agy の出力（JSON ラッパーまたは Markdown 内の ```json ... ``` ブロック）からサマリーを抽出する。"""
    text_to_scan = stdout_text.strip()
    if not text_to_scan:
        return None

    # 1. まず stdout 自体が agy の --output-format json か試す
    try:
        outer = json.loads(text_to_scan)
        if isinstance(outer, dict):
            if "improve" in outer or "tripo" in outer:
                return outer
            for key in ("result", "response", "text", "output", "content", "message"):
                val = outer.get(key)
                if isinstance(val, str):
                    text_to_scan = val
                    break
    except json.JSONDecodeError:
        pass

    # 2. Markdown の末尾 ```json ... ``` ブロックを探索
    matches = re.findall(r"```json\s*(\{.*?\})\s*```", text_to_scan, flags=re.DOTALL)
    for raw in reversed(matches):
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            continue
    return None


def write_latest_summary(payload: dict[str, Any]) -> None:
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    summary_path = LOGS_DIR / "latest_summary.json"
    summary_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Gemini Tasks 連動 VRMNailAttacher 定期監視ランナー"
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="事前ヘルスチェックとプロンプト生成・コマンド表示のみ行い、agy は起動しない",
    )
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="agy を読み取り専用モードで起動し、シートの未処理件数確認のみ行う（変更・生成・書き戻しなし）",
    )
    parser.add_argument(
        "--flow",
        choices=("all", "improve", "tripo"),
        default="all",
        help="実行するフロー（既定: all）",
    )
    parser.add_argument(
        "--max-prs",
        type=int,
        default=1,
        help="1 回の実行で作成する自動改善 PR の上限件数（既定: 1）",
    )
    parser.add_argument(
        "--max-tripo",
        type=int,
        default=3,
        help="1 回の実行で Tripo CLI により生成するモデルの上限件数（既定: 3）",
    )
    parser.add_argument(
        "--tripo-model",
        type=str,
        default="",
        help="tripo make へ渡すモデル指定（例: tripo-v3.1, tripo-p1, tripo-p2）",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=1800,
        help="agy 実行のタイムアウト秒数（既定: 1800）",
    )
    parser.add_argument(
        "--model",
        type=str,
        default="",
        help="agy CLI へ渡すモデル名（任意）",
    )
    parser.add_argument(
        "--effort",
        choices=("low", "medium", "high", "xhigh", "max"),
        default="",
        help="agy CLI へ渡す推論エフォート（任意）",
    )
    parser.add_argument(
        "--permission-mode",
        choices=("settings", "auto"),
        default="settings",
        help="agy 無人実行の権限方式（settings: agy_permissions.json / auto: --mode auto、既定: settings）",
    )
    parser.add_argument(
        "--no-worktree",
        action="store_true",
        help="フロー 2 で一時 git worktree を作成せずメイン作業ディレクトリを使用する",
    )
    parser.add_argument(
        "--notify",
        action="store_true",
        help="完了・失敗時に macOS デスクトップ通知を送信する",
    )
    parser.add_argument(
        "--keep-logs",
        type=int,
        default=30,
        help="保持するログファイル世代数（既定: 30）",
    )
    return parser.parse_args(argv)


def main(argv: list[str]) -> int:
    args = parse_args(argv)

    if not REPO_ROOT.exists():
        print(
            f"[WARN] リポジトリパスが存在しません（外付けボリューム未マウント等）: {REPO_ROOT}",
            file=sys.stderr,
        )
        return 0

    now = datetime.now(JST)
    run_id = now.strftime("%Y%m%d-%H%M%S")
    run_at = now.isoformat(timespec="seconds")
    log_path = LOGS_DIR / f"monitor-{run_id}.log"
    logger = MonitorLogger(log_path)

    lock_fp = acquire_lock(LOCK_FILE)
    if lock_fp is None:
        logger.log(
            "WARN",
            f"前回の定期監視プロセスが実行中のためスキップします（lock: {LOCK_FILE}）。",
        )
        logger.close()
        return 0

    worktree_path: Optional[Path] = None
    exit_code = 0
    summary_record: dict[str, Any] = {
        "run_id": run_id,
        "started_at": run_at,
        "finished_at": "",
        "mode": "dry-run" if args.dry_run else ("check-only" if args.check_only else "run"),
        "flow": args.flow,
        "permission_mode": args.permission_mode,
        "status": "running",
        "exit_code": 0,
        "log_file": str(log_path),
        "preflight_errors": [],
        "agent_summary": None,
    }

    try:
        logger.log(
            "INFO",
            f"定期監視を開始します (run_id={run_id}, mode={summary_record['mode']}, flow={args.flow})",
        )

        # 1. 事前ヘルスチェック
        preflight_errors = preflight_checks(args, logger)
        summary_record["preflight_errors"] = preflight_errors
        if preflight_errors:
            for err in preflight_errors:
                logger.log("ERROR", f"Preflight 失敗: {err}")
            summary_record["status"] = "preflight_failed"
            exit_code = 1
            return exit_code

        # 2. 必要なら一時 git worktree 作成
        needs_worktree = (
            args.flow in ("all", "improve")
            and not args.no_worktree
            and not args.dry_run
            and not args.check_only
        )
        if needs_worktree:
            worktree_path = create_worktree(run_id, logger)

        # 3. プロンプト生成 & コマンド構築
        prompt = render_prompt(args, run_id, run_at, worktree_path)
        logger.write_raw("Rendered Prompt", prompt)
        agy_cmd = build_agy_command(args, prompt)

        if args.dry_run:
            printable_cmd = [
                "<PROMPT>" if idx == 2 else part for idx, part in enumerate(agy_cmd)
            ]
            logger.log("INFO", f"[DRY-RUN] 実行予定コマンド: {' '.join(printable_cmd)}")
            logger.log("INFO", "[DRY-RUN] Preflight・プロンプト展開・ロック動作が正常に完了しました。")
            summary_record["status"] = "dry_run_ok"
            exit_code = 0
            return exit_code

        # 4. agy 非対話実行
        logger.log("INFO", f"Antigravity CLI を起動します（timeout={args.timeout}s）...")
        proc = run_cmd(agy_cmd, cwd=REPO_ROOT, timeout=args.timeout + 60)
        logger.write_raw("agy stdout", proc.stdout)
        if proc.stderr:
            logger.write_raw("agy stderr", proc.stderr)

        agent_summary = extract_agent_summary(proc.stdout)
        summary_record["agent_summary"] = agent_summary
        exit_code = proc.returncode
        summary_record["status"] = "ok" if exit_code == 0 else "failed"
        logger.log("INFO", f"Antigravity CLI が終了しました（exit_code={exit_code}）。")
        return exit_code

    except subprocess.TimeoutExpired:
        logger.log("ERROR", f"実行がタイムアウトしました（>{args.timeout}s）。")
        summary_record["status"] = "timeout"
        exit_code = 124
        return exit_code
    except Exception as exc:
        logger.log("ERROR", f"予期しないエラーが発生しました: {exc}")
        summary_record["status"] = "error"
        exit_code = 1
        return exit_code
    finally:
        if worktree_path is not None:
            try:
                cleanup_worktree(worktree_path, logger)
            except Exception as cleanup_exc:
                logger.log("WARN", f"worktree 削除時に警告が発生しました: {cleanup_exc}")

        summary_record["finished_at"] = datetime.now(JST).isoformat(timespec="seconds")
        summary_record["exit_code"] = exit_code
        write_latest_summary(summary_record)
        rotate_logs(LOGS_DIR, args.keep_logs)

        if args.notify:
            notify_status = "完了" if exit_code == 0 else f"失敗 (code={exit_code})"
            send_macos_notification(
                "VRMNailAttacher 定期監視",
                f"{notify_status} / flow={args.flow} / mode={summary_record['mode']}",
            )

        release_lock(lock_fp)
        logger.close()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
