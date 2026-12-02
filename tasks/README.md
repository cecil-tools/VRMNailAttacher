# Gemini Tasks 連動 アプリ機能改善

Gemini Tasks で生成・更新される Google スプレッドシートを Antigravity で定期監視し、**コード改善（Draft PR 作成）**および **Tripo 3D CLI による指輪 3D アセット（GLB）生成**を継続的に行うためのワークフロー仕様・運用ガイドです。

---

## 全体フロー

```mermaid
flowchart TD
    A["Gemini Tasks: スプレッドシート更新"] --> S["定期トリガー (macOS launchd / 手動 CLI)"]
    S --> M["tasks/scripts/monitor.py (ロック・事前診断・worktree隔離)"]
    M --> B["Antigravity CLI (agy -p + gemini-tasks-sync スキル)"]
    B --> C["フロー1: google-sheets MCP (get_values) で 2 シート読込・未処理行抽出"]
    C --> D["フロー2: 日次改善ログ 処理"]
    C --> E["フロー3: Tripo 3D指輪素材 処理"]

    D --> D1["LP・ツール改善提案の実装可否を判断"]
    D1 -->|"実装可"| D2["一時 worktree (origin/main) で実装"]
    D2 --> D3["app/ で lint・build 検証"]
    D3 --> D4["gh pr create --draft で PR 作成"]
    D4 --> D5["F/H/I 列へ PR 作成済・URL・備考を書戻し"]
    D1 -->|"見送り"| D6["F/I 列へ 見送り・理由 を書戻し"]

    E --> E1["tripo doctor / balance 確認"]
    E1 --> E2["tripo make --dry-run --json で事前検証"]
    E2 --> E3["tripo make で tasks/tripo3d/<row>_<slug>/ へ GLB 出力"]
    E3 --> E4["preview.png で品質確認"]
    E4 --> E5["H/I/J 列へ GLB生成済・ファイルパス・備考を追記"]
```

---

## 対象ドキュメント & 実シート仕様（検証済み）

- **ドキュメント名**: VRMツール収益化（月額10万円）＆日次改善トラッカー
- **URL**: https://docs.google.com/spreadsheets/d/1djuftSRE3BKV3Mx43btpW_6Vcqr71QCnNg9s1F-Q3Ww/edit?gid=2#gid=2
- **Spreadsheet ID**: `1djuftSRE3BKV3Mx43btpW_6Vcqr71QCnNg9s1F-Q3Ww`

### 1. `日次改善ログ` シート（ヘッダー: 4 行目 / データ: 5 行目〜）

```json
// MCP: google-sheets / get_values
{
  "spreadsheetId": "1djuftSRE3BKV3Mx43btpW_6Vcqr71QCnNg9s1F-Q3Ww",
  "range": "'日次改善ログ'!A4:I"
}
```

| 列 | 列名 | 種別 | 用途 |
| :---: | :--- | :--- | :--- |
| `A` | `日付` | 入力 | 提案日（ブランチ名生成に使用） |
| `B` | `トレンド・市場気づき` | 入力 | 背景コンテキスト参照 |
| `C` | **`LP・ツール改善提案`** | 入力 | 自動実装可否の判断対象 |
| `D` | `X/集客アクション案` | 参考 | — |
| `E` | `収益化・単価アップ施策` | 参考 | — |
| `F` | **`ステータス`** | 入力/書戻し | 未処理条件: **`提案済`**（または空欄）→ 処理後に `PR作成済` / `見送り` / `失敗` へ更新 |
| `G` | `参照元URL` | 参考 | — |
| `H` | `PR URL` | 書戻し | 作成した Draft PR の URL（初回空欄時に `H4` へ見出し設定） |
| `I` | `備考` | 書戻し | 見送り理由・ブランチ名・処理日時・エラー概要（初回空欄時に `I4` へ見出し設定） |

### 2. `Tripo 3D指輪素材` シート（ヘッダー: 7 行目 / データ: 8 行目〜）

> [!NOTE]
> 1 行目の見出しは「Tripo 3D指輪素材アセット一覧（VRM手元コーデ用）」ですが、実際のタブ名は **`Tripo 3D指輪素材`** です。

```json
// MCP: google-sheets / get_values
{
  "spreadsheetId": "1djuftSRE3BKV3Mx43btpW_6Vcqr71QCnNg9s1F-Q3Ww",
  "range": "'Tripo 3D指輪素材'!A7:J"
}
```

| 列 | 列名 | 種別 | 用途 |
| :---: | :--- | :--- | :--- |
| `A` | `生成日` | 入力 | 日付 |
| `B` | **`デザイン名`** | 入力 | 出力フォルダ `<row>_<slug>` の生成元 |
| `C` | `テイスト・用途` | 参考 | — |
| `D` | **`推奨ポリゴン数`** | 入力 | 目安 1,500〜3,500 tris（**最大 5,000 tris 以下**）→ `-p face_limit=...` の基準 |
| `E` | `画像URL（Drive保存先）` | 参考 | 参考画像リンク |
| `F` | **`Tripo 3D用プロンプト`** | 入力 | `tripo make` へ渡す英語プロンプト |
| `G` | `BOOTHセット案` | 参考 | — |
| `H` | **`ステータス`** | 入力/書戻し | 未処理条件: **`GLB化待ち`**（または空欄）→ 処理後に `GLB生成済` / `要再生成` / `失敗` へ更新 |
| `I` | `出力ファイル名` | 書戻し | 出力 GLB 相対パス（例: `tasks/tripo3d/008_winter_crescent_ring/model.glb`。初回 `I7` 見出し設定） |
| `J` | `備考` | 書戻し | 消費クレジット・`task_id`・処理日時・品質メモ（初回 `J7` 見出し設定） |

---

## 前提環境・ツール要件

| ツール / 連携 | 役割 | 確認コマンド / 備考 |
| :--- | :--- | :--- |
| **Google Sheets 公式 MCP (`google-sheets`)** | スプレッドシートの読み取り（`get_values`）・狭範囲書き戻し（`update_values`） | `~/.gemini/config/mcp_config.json` に `https://sheetsmcp.googleapis.com/mcp/v1`（`authProviderType: "google_credentials"`）を設定・`agy mcp list` で `enabled` 確認（※GCP 側で `sheets.googleapis.com`・`sheetsmcp.googleapis.com` 有効化、`roles/mcp.toolUser` 付与、`spreadsheets` スコープ付き ADC 発行が必要。詳細: [公式ガイド](https://developers.google.com/workspace/guides/configure-mcp-servers?hl=ja)） |
| **Antigravity CLI (`agy`)** | 定期監視スクリプトからの非対話エージェント起動 | `agy --help` |
| **GitHub CLI (`gh`)** | Draft PR 作成・状態確認 | `gh auth status` でログイン済みであること |
| **Tripo CLI (`tripo`)** | テキストプロンプトからの 3D（GLB）生成 | `tripo doctor` / `tripo balance`（詳細は [AGENTS.md](../AGENTS.md) 参照） |
| **Node.js / npm** | `app/` の静的解析・ビルド検証 | Node.js `v24.12.0` 推奨（`npm` は必ず `app/` で実行） |
| **Python 3** | 定期監視ランナー（`monitor.py`）実行 | 標準ライブラリのみ（追加パッケージ不要） |

> [!CAUTION]
> セキュリティ保護のため、監視スクリプトおよびエージェントは `.env` や `.env.key`・認証 JSON などの機密ファイルに**絶対にアクセス（閲覧・編集・検索・コミット）しません**。また `tasks/scripts/agy_permissions.json` の `deny` ルールでも `.env` 系ファイル・`config/`・旧 `gsheets` CLI・破壊的 MCP ツール（`batch_clear_values` / `update_spreadsheet`）・`git push --force` を明示的に禁止しています。

---

## 定期監視スクリプトの使い方

実務の監視実行はリポジトリ同梱の [monitor.py](scripts/monitor.py) とワークスペーススキル [SKILL.md](../.agents/skills/gemini-tasks-sync/SKILL.md) で行います。

### 1. 手動テスト・ドライラン

```bash
# ① ローカル事前診断のみ（agy 未起動・クレジット消費なし・変更なし）
python3 tasks/scripts/monitor.py --dry-run

# ② スプレッドシート読み取り確認のみ（変更・PR作成・Tripo生成なし）
python3 tasks/scripts/monitor.py --check-only

# ③ フロー 3（Tripo 3D 生成）のみ最大 1 件テスト実行
python3 tasks/scripts/monitor.py --flow tripo --max-tripo 1 --tripo-model tripo-v3.1

# ④ フロー 2（自動改善 Draft PR）のみ最大 1 件実行（一時 git worktree 内で安全に隔離実行）
python3 tasks/scripts/monitor.py --flow improve --max-prs 1

# ⑤ 全フロー通常実行（既定: max-prs=1, max-tripo=3）+ macOS 完了通知
python3 tasks/scripts/monitor.py --notify
```

#### 主なオプション
| オプション | 既定値 | 説明 |
| :--- | :--- | :--- |
| `--dry-run` | `false` | 事前ヘルスチェック・プロンプト展開・ロック確認のみ（`agy` 未起動） |
| `--check-only` | `false` | `agy` を読み取り専用で起動し、未処理件数確認のみ行う |
| `--flow <all\|improve\|tripo>` | `all` | 実行対象のフローを選択 |
| `--max-prs <N>` | `1` | 1 回の実行で作成する Draft PR の上限 |
| `--max-tripo <N>` | `3` | 1 回の実行で Tripo 生成するモデルの上限 |
| `--tripo-model <model>` | 未指定 | `tripo make --model` の明示指定（例: `tripo-v3.1`） |
| `--permission-mode <settings\|auto>` | `settings` | `settings`: [agy_permissions.json](scripts/agy_permissions.json) の最小権限ルール / `auto`: `agy --mode auto` |
| `--timeout <sec>` | `1800` | `agy` 非対話実行のタイムアウト秒数 |
| `--no-worktree` | `false` | 一時 `git worktree` を使わず実行（メイン作業ツリーがクリーンな場合のみ許可） |
| `--notify` | `false` | 完了・失敗時に macOS デスクトップ通知を送信 |

### 2. macOS `launchd` による日次定期監視の登録

[setup_launchd.sh](scripts/setup_launchd.sh) を使うと、`~/Library/LaunchAgents/com.ceciltools.vrmnailattacher.gemini-tasks-monitor.plist` を生成して定期実行を管理できます。

```bash
# 生成される plist 内容の事前確認（登録しない）
./tasks/scripts/setup_launchd.sh print-plist --hour 9 --minute 0 --notify

# 毎日 09:00 (JST) で定期実行を登録
./tasks/scripts/setup_launchd.sh install --hour 9 --minute 0 --notify

# 登録状態と最新実行サマリーの確認
./tasks/scripts/setup_launchd.sh status

# 登録済みジョブの即時テスト実行
./tasks/scripts/setup_launchd.sh run-now

# 登録解除・plist 削除
./tasks/scripts/setup_launchd.sh uninstall
```

---

## 実行フロー詳細

### フロー 1: スプレッドシート読み込み & 対象抽出

1. `google-sheets` MCP サーバーの `get_values` で `日次改善ログ` および `Tripo 3D指輪素材` シートを読み込む。
2. 未処理行のみ抽出する（`日次改善ログ`: `F` 列が `提案済` または空欄、`Tripo 3D指輪素材`: `H` 列が `GLB化待ち` または空欄）。
3. 1 回の上限件数（既定: フロー 2 = 1 件、フロー 3 = 3 件）の範囲内で処理する。

### フロー 2: `日次改善ログ` → 実装可否判断 & Draft PR 作成

1. **採否判断基準**:
   - **自動実装対象**: UI/UX 微修正、文言・OGP/SEO 改善、LP セクション追加・改善、既存 Vue / Three.js 構造内で完結する軽量機能追加、軽微なバグ修正。
   - **見送り（人間レビュー待ち）**: 決済・認証・外部サービス契約が必須、要件が曖昧、大規模アーキテクチャ刷新、未支給デザイン素材・権利確認が必須。
2. **一時 `git worktree` での隔離実装**:
   - `monitor.py` が `origin/main` から `tasks/.worktree/run-<run_id>` を自動作成するため、普段の開発ブランチや未コミット変更を汚さない。
   - 作業ブランチ命名規則: `auto/improve-YYYYMMDD-<slug>-dev`
3. **必須品質チェック（`<worktree>/app/`）**:
   ```bash
   npm ci
   npm run lint
   npm run build
   ```
4. **Draft PR 作成 & シート書き戻し**:
   - `gh pr create --draft` で作成し、`日次改善ログ` の `F`（`PR作成済` / `見送り` / `失敗`）・`H`（PR URL）・`I`（備考）へ狭範囲書き戻しを行う。

### フロー 3: `Tripo 3D指輪素材` → `tripo` CLI による GLB 出力

1. **事前診断・残高確認**: `tripo doctor` / `tripo balance`
2. **事前検証（クレジット消費なし）**:
   - `D` 列の推奨ポリゴン数（最大 5,000 tris 以下）を踏まえ `-p face_limit=3000` 等を指定し事前検証する。
   ```bash
   tripo make "<prompt>" -o tasks/tripo3d/<row_3digits>_<slug> -p face_limit=3000 --dry-run --json
   ```
3. **本生成実行**:
   ```bash
   tripo make "<prompt>" -o tasks/tripo3d/<row_3digits>_<slug> -p face_limit=3000 --json --yes --no-open
   ```
4. **品質確認 & シート追記**:
   - 出力された `preview.png` で指輪形状・内径貫通・質感を確認し、`Tripo 3D指輪素材` の `H`（`GLB生成済` / `要再生成` / `失敗`）・`I`（`tasks/tripo3d/<row_3digits>_<slug>/model.glb`）・`J`（消費クレジット・`task_id`・処理日時）へ追記する。
5. **終了コード別対応**:
   - `0`: 正常終了 / `2`: パラメータ修正 / `3`: 認証エラー中断 / `4`: クレジット不足中断 / `5`: ポリシー違反スキップ / `6`: 失敗記録（自動返金） / `7, 9`: 一時エラーとして次回再試行。

---

## ディレクトリ構成 & Git 管理方針

```text
.agents/
└── skills/
    └── gemini-tasks-sync/
        └── SKILL.md                  # Antigravity 実行用ワークスペーススキル
tasks/
├── README.md                         # 本仕様書・運用ガイド
├── scripts/
│   ├── monitor.py                    # 定期監視ランナー本体（ロック・診断・worktree管理・ログ）
│   ├── monitor_prompt.md             # agy へ渡すプロンプトテンプレート
│   ├── agy_permissions.json          # 無人実行時の最小権限・禁止ルール定義
│   └── setup_launchd.sh              # macOS launchd 登録・解除・状態確認ヘルパー
├── tripo3d/                          # Tripo CLI 出力先（生成物は .gitignore でローカル保管）
│   └── .gitkeep
├── logs/                             # 実行ログ・最新サマリー JSON（.gitignore 対象）
│   └── .gitkeep
└── .worktree/                        # フロー 2 隔離用一時 worktree（実行終了時に自動削除・.gitignore 対象）
```

- **生成物・ログの扱い**: `tasks/tripo3d/*`（`.gitkeep` 除く）、`tasks/logs/*`（`.gitkeep` 除く）、`tasks/.worktree/`、`tasks/.monitor.lock` はすべて `.gitignore` で除外しています。
- **アプリ本体への採用境界**: 品質確認を通過し VRMNailAttacher へ正式採用が決まった指輪 GLB のみ、`app/public/models/` 配下へ配置して別 PR で組み込みます。
