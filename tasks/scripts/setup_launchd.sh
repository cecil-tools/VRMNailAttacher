#!/usr/bin/env bash
#
# macOS launchd による Gemini Tasks 定期監視ジョブの登録・解除・状態確認ヘルパー
#
# 使い方:
#   ./tasks/scripts/setup_launchd.sh install [--hour 9] [--minute 0] [--flow all] [--permission-mode settings] [--notify]
#   ./tasks/scripts/setup_launchd.sh uninstall
#   ./tasks/scripts/setup_launchd.sh status
#   ./tasks/scripts/setup_launchd.sh run-now
#   ./tasks/scripts/setup_launchd.sh print-plist [--hour 9] [--minute 0]
#

set -euo pipefail

LABEL="com.ceciltools.vrmnailattacher.gemini-tasks-monitor"
PLIST_DIR="${HOME}/Library/LaunchAgents"
PLIST_PATH="${PLIST_DIR}/${LABEL}.plist"
GUI_DOMAIN="gui/$(id -u)"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TASKS_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
REPO_ROOT="$(cd "${TASKS_DIR}/.." && pwd)"
MONITOR_PY="${SCRIPT_DIR}/monitor.py"
LOGS_DIR="${TASKS_DIR}/logs"

HOUR=9
MINUTE=0
FLOW="all"
PERMISSION_MODE="settings"
NOTIFY=0
TRIPO_MODEL=""

usage() {
  cat <<'EOF'
使い方:
  setup_launchd.sh <command> [options]

コマンド:
  install      launchd plist を生成して定期実行を登録（既定: 毎日 09:00 JST）
  uninstall    launchd から登録解除し plist を削除
  status       登録状態・最新サマリー・最新ログを表示
  run-now      登録済みジョブを即時実行（launchctl kickstart）
  print-plist  生成される plist の内容のみ標準出力へ表示（登録しない）

オプション (install / print-plist):
  --hour <0-23>                     実行時（既定: 9）
  --minute <0-59>                   実行分（既定: 0）
  --flow <all|improve|tripo>        実行フロー（既定: all）
  --permission-mode <settings|auto> agy 権限方式（既定: settings）
  --tripo-model <model>             tripo make モデル指定（任意）
  --notify                          完了/失敗時に macOS 通知を有効化
EOF
}

resolve_python() {
  if command -v python3 >/dev/null 2>&1; then
    command -v python3
  else
    echo "/usr/bin/python3"
  fi
}

build_path_env() {
  local entries=()
  local candidates=(
    "${HOME}/.local/bin"
    "${HOME}/.gemini/antigravity/bin"
    "${HOME}/.nodenv/shims"
    "${HOME}/.pyenv/shims"
    "/opt/homebrew/bin"
    "/usr/local/bin"
    "/usr/bin"
    "/bin"
    "/usr/sbin"
    "/sbin"
  )
  local dir
  for dir in "${candidates[@]}"; do
    if [[ -d "${dir}" ]]; then
      entries+=("${dir}")
    fi
  done
  local IFS=":"
  echo "${entries[*]}"
}

generate_plist() {
  local python_bin path_env
  python_bin="$(resolve_python)"
  path_env="$(build_path_env)"

  cat <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>

  <key>ProgramArguments</key>
  <array>
    <string>${python_bin}</string>
    <string>${MONITOR_PY}</string>
    <string>--flow</string>
    <string>${FLOW}</string>
    <string>--permission-mode</string>
    <string>${PERMISSION_MODE}</string>
EOF

  if [[ -n "${TRIPO_MODEL}" ]]; then
    cat <<EOF
    <string>--tripo-model</string>
    <string>${TRIPO_MODEL}</string>
EOF
  fi

  if [[ "${NOTIFY}" -eq 1 ]]; then
    cat <<EOF
    <string>--notify</string>
EOF
  fi

  cat <<EOF
  </array>

  <key>WorkingDirectory</key>
  <string>${REPO_ROOT}</string>

  <key>EnvironmentVariables</key>
  <dict>
    <key>HOME</key>
    <string>${HOME}</string>
    <key>PATH</key>
    <string>${path_env}</string>
    <key>LANG</key>
    <string>ja_JP.UTF-8</string>
    <key>TZ</key>
    <string>Asia/Tokyo</string>
  </dict>

  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>${HOUR}</integer>
    <key>Minute</key>
    <integer>${MINUTE}</integer>
  </dict>

  <key>StandardOutPath</key>
  <string>${LOGS_DIR}/launchd.stdout.log</string>
  <key>StandardErrorPath</key>
  <string>${LOGS_DIR}/launchd.stderr.log</string>

  <key>RunAtLoad</key>
  <false/>
</dict>
</plist>
EOF
}

if [[ $# -lt 1 ]]; then
  usage
  exit 1
fi

COMMAND="$1"
shift

while [[ $# -gt 0 ]]; do
  case "$1" in
    --hour)
      HOUR="$2"
      shift 2
      ;;
    --minute)
      MINUTE="$2"
      shift 2
      ;;
    --flow)
      FLOW="$2"
      shift 2
      ;;
    --permission-mode)
      PERMISSION_MODE="$2"
      shift 2
      ;;
    --tripo-model)
      TRIPO_MODEL="$2"
      shift 2
      ;;
    --notify)
      NOTIFY=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "不明なオプション: $1" >&2
      usage
      exit 2
      ;;
  esac
done

case "${COMMAND}" in
  print-plist)
    generate_plist
    ;;
  install)
    mkdir -p "${PLIST_DIR}" "${LOGS_DIR}"
    generate_plist > "${PLIST_PATH}"
    plutil -lint "${PLIST_PATH}" >/dev/null
    launchctl bootout "${GUI_DOMAIN}/${LABEL}" >/dev/null 2>&1 || true
    launchctl bootstrap "${GUI_DOMAIN}" "${PLIST_PATH}"
    printf 'launchd ジョブを登録しました: %s (毎日 %02d:%02d JST)\n' "${LABEL}" "${HOUR}" "${MINUTE}"
    echo "plist: ${PLIST_PATH}"
    ;;
  uninstall)
    launchctl bootout "${GUI_DOMAIN}/${LABEL}" >/dev/null 2>&1 || true
    if [[ -f "${PLIST_PATH}" ]]; then
      rm -f "${PLIST_PATH}"
      echo "削除しました: ${PLIST_PATH}"
    else
      echo "plist は存在しません: ${PLIST_PATH}"
    fi
    echo "launchd ジョブを解除しました: ${LABEL}"
    ;;
  status)
    echo "=== launchd 登録状態 ==="
    if [[ -f "${PLIST_PATH}" ]]; then
      echo "plist: ${PLIST_PATH} (あり)"
    else
      echo "plist: ${PLIST_PATH} (未作成)"
    fi
    launchctl print "${GUI_DOMAIN}/${LABEL}" 2>/dev/null | head -n 25 || echo "launchd 未登録"
    echo ""
    echo "=== 最新実行サマリー ==="
    if [[ -f "${LOGS_DIR}/latest_summary.json" ]]; then
      cat "${LOGS_DIR}/latest_summary.json"
    else
      echo "(まだ実行履歴がありません)"
    fi
    ;;
  run-now)
    if [[ ! -f "${PLIST_PATH}" ]]; then
      echo "先に install を実行してください: ${PLIST_PATH} が見つかりません" >&2
      exit 1
    fi
    launchctl kickstart -k "${GUI_DOMAIN}/${LABEL}"
    echo "即時実行をトリガーしました: ${LABEL}"
    echo "ログ確認: ${LOGS_DIR}/"
    ;;
  *)
    echo "不明なコマンド: ${COMMAND}" >&2
    usage
    exit 2
    ;;
esac
