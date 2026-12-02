---
name: gemini-tasks-sync
description: >-
  Reads the Gemini Tasks Google Spreadsheet for VRMNailAttacher using the official
  google-sheets MCP server (get_values / update_values), evaluates and implements
  feasible LP/tool improvement proposals as Draft PRs (Flow 2), and generates ring
  3D GLB assets via the tripo CLI (Flow 3), writing results back to the sheet via MCP.
  Use this skill during scheduled monitoring runs or when asked to sync and process
  Gemini Tasks items.
---

# Gemini Tasks 連動 自動改善 & Tripo 3D アセット生成スキル

[tasks/README.md](../../../tasks/README.md) および [AGENTS.md](../../../AGENTS.md) に従い、公式 **Google Sheets MCP サーバー（`google-sheets`）** を使用してスプレッドシートの未処理タスクを安全に処理します。

## 厳守事項（セキュリティ・安全装置）

- **機密ファイル禁止**: `.env`・`.env.key`・ローカル認証 JSON には絶対にアクセス（閲覧・編集・検索・コミット）しない。
- **Workspace REST API 直接呼び出し禁止**: 旧 `gsheets` CLI や直接 REST API 呼び出しは使用せず、必ず MCP サーバー **`google-sheets`** のツールを使用する。
- **破壊的スプレッドシート操作禁止**: `google-sheets` MCP の `batch_clear_values` および `update_spreadsheet` は絶対に実行しない。書き戻しは必ず対象セルのみの狭範囲 `update_values` を使用する。
- **メインブランチ・作業ツリー保護**: `main` へ直接コミットしない。プロンプトで `worktree_path` が指定されている場合、コード変更・ビルド・コミット・PR 作成はすべて `worktree_path` 内で完結させ、メインの作業ディレクトリにある `app/` は変更しない。
- **上限遵守**: プロンプトで指定された 1 回あたりの上限（既定: `max_prs=1`, `max_tripo=3`）を超えない。
- **コスト事前検証**: `tripo make` は必ず `--dry-run --json` でエラーなし・コスト確認を行ってから本実行する。

---

## スプレッドシート定義（実構造・MCP ツール仕様）

- **Spreadsheet ID**: `1djuftSRE3BKV3Mx43btpW_6Vcqr71QCnNg9s1F-Q3Ww`
- **使用 MCP サーバー**: `google-sheets`（`https://sheetsmcp.googleapis.com/mcp/v1`）
  - 読取ツール: `get_values`（引数: `spreadsheetId`, `range`）、必要に応じ `get_spreadsheet`
  - 書込ツール: `update_values`（引数: `spreadsheetId`, `range`, `values`: 2 次元配列 `[[...]]`）

### 1. `日次改善ログ`（ヘッダー: 4 行目 / データ: 5 行目〜）
- MCP 読取呼び出し:
  - Server: `google-sheets` / Tool: `get_values`
  - Arguments: `{ "spreadsheetId": "1djuftSRE3BKV3Mx43btpW_6Vcqr71QCnNg9s1F-Q3Ww", "range": "'日次改善ログ'!A4:I" }`
- 列マッピング:
  - `A`: `日付`
  - `B`: `トレンド・市場気づき`
  - `C`: `LP・ツール改善提案`（対象テキスト）
  - `D`: `X/集客アクション案`
  - `E`: `収益化・単価アップ施策`
  - `F`: `ステータス`（未処理条件: `提案済` または空欄）
  - `G`: `参照元URL`
  - `H`: `PR URL`（書き戻し列。`H4` が空なら初回に `PR URL` を設定）
  - `I`: `備考`（書き戻し列。`I4` が空なら初回に `備考` を設定）

### 2. `Tripo 3D指輪素材`（ヘッダー: 7 行目 / データ: 8 行目〜）
- MCP 読取呼び出し:
  - Server: `google-sheets` / Tool: `get_values`
  - Arguments: `{ "spreadsheetId": "1djuftSRE3BKV3Mx43btpW_6Vcqr71QCnNg9s1F-Q3Ww", "range": "'Tripo 3D指輪素材'!A7:J" }`
- 列マッピング:
  - `A`: `生成日`
  - `B`: `デザイン名`
  - `C`: `テイスト・用途`
  - `D`: `推奨ポリゴン数`（目安 1,500〜3,500 tris / 最大 5,000 tris 以下）
  - `E`: `画像URL（Drive保存先）`
  - `F`: `Tripo 3D用プロンプト`
  - `G`: `BOOTHセット案`
  - `H`: `ステータス`（未処理条件: `GLB化待ち` または空欄）
  - `I`: `出力ファイル名`（書き戻し列。`I7` が空なら初回に `出力ファイル名` を設定）
  - `J`: `備考`（書き戻し列。`J7` が空なら初回に `備考` を設定）

---

## 実行手順

### Step 1: シート読み込み & 未処理行の抽出
1. 実行対象フロー（`flow`: `all` / `improve` / `tripo`）に応じて、対象シートを `google-sheets` MCP の `get_values` で取得する。
2. 未処理行を抽出する。未処理行が 0 件のフローはスキップして結果サマリーへ進む。
3. 書き戻し前に、必要に応じて見出し行の空きセルのみ `update_values` で 1 回書き込む（既存セルには触れない）:
   - `日次改善ログ`: `H4` / `I4` が空なら `range: "'日次改善ログ'!H4:I4"`, `values: [["PR URL", "備考"]]`
   - `Tripo 3D指輪素材`: `I7` / `J7` が空なら `range: "'Tripo 3D指輪素材'!I7:J7"`, `values: [["出力ファイル名", "備考"]]`

### Step 2: フロー 2（`日次改善ログ` → 自動改善 Draft PR 作成）
`flow` が `all` または `improve` の場合に、未処理行を順に評価し、`PR作成済` になった件数が `max_prs`（既定 1 件）に達するまで（または全未処理行を評価し終えるまで）処理する。見送り行はその場でシートへ `見送り` と理由を書き戻し、次の未処理行へ進む。

1. **既存コード調査と実装可否判断**:
   - 未処理行（`F` 列が `提案済` または空欄）の `C` 列（`LP・ツール改善提案`）と `B` 列を読み込む。
   - 既存コードの調査は軽量モデル（`research` サブエージェント / `flash`）を活用する。
   - 以下の基準で採否を判断する:
     - **自動実装可**: UI/UX 微修正、文言・メタ情報・OGP/SEO 改善、LP セクション追加、既存 Vue / Three.js 構造内で完結する軽量機能追加、軽微なバグ修正。
     - **見送り**: 課金・決済・認証・外部サービス契約が必須、未確定の外部 URL（BOOTH/Pro 等）に依存、要件が曖昧、大規模アーキテクチャ刷新、未支給のデザイン素材・権利確認が必須。
   - 見送りの場合はコード変更せず、`google-sheets` MCP の `update_values` で該当行へ狭範囲書き戻しを行う:
     - `range: "'日次改善ログ'!F<row>"`, `values: [["見送り"]]`
     - `range: "'日次改善ログ'!I<row>"`, `values: [["<YYYY-MM-DD HH:MM> 見送り理由"]]`
2. **作業ブランチ作成 & 実装（`worktree_path` 内）**:
   - `git -C <worktree_path> checkout -b auto/improve-<YYYYMMDD>-<slug>-dev`
   - 最小限かつクリーンな変更を `<worktree_path>/app/` に実装する。
3. **必須品質チェック（`<worktree_path>/app/`）**:
   - `cd` チェーンを避け、`npm --prefix <worktree_path>/app` を使用する:
     - `node_modules` が未作成なら `npm --prefix <worktree_path>/app ci` を実行する。
     - `npm --prefix <worktree_path>/app run lint` および `npm --prefix <worktree_path>/app run build` を実行し、両方成功することを確認する。
   - 失敗して解消できない場合は変更をコミット・push せず、`update_values` で `F<row>` に `失敗`、`I<row>` に原因を書き戻して終了する。
4. **コミット・Push・Draft PR 作成**:
   - `git -C <worktree_path> add ...`、`git -C <worktree_path> commit -m "<日本語メッセージ>"`、`git -C <worktree_path> push -u origin <branch>` を実行する。
   - `gh pr create --draft --base main --head <branch> --title "<日本語タイトル>" --body "<本文>"` で Draft PR を作成する（本文にシート行番号・提案内容・判断根拠・変更概要・lint/build 検証結果・Firebase Preview 確認項目を記載）。
5. **シート書き戻し（`update_values`）**:
   - `range: "'日次改善ログ'!F<row>"`, `values: [["PR作成済"]]`
   - `range: "'日次改善ログ'!H<row>:I<row>"`, `values: [["<PR URL>", "<YYYY-MM-DD HH:MM> branch=<branch>"]]`

### Step 3: フロー 3（`Tripo 3D指輪素材` → `tripo` CLI による GLB 生成）
`flow` が `all` または `tripo` の場合に、最大 `max_tripo` 件（既定 3 件）まで処理する。

1. **事前診断**:
   ```bash
   tripo doctor
   tripo balance
   ```
   認証エラー（終了コード `3`）またはクレジット不足（終了コード `4`）ならフロー 3 を即時中断する。
2. **各未処理行（`H` 列が `GLB化待ち` または空欄）の生成**:
   - `B` 列（デザイン名）から英数字小文字とアンダースコアの `<slug>` を生成し、出力先を `tasks/tripo3d/<row_3digits>_<slug>`（例: `tasks/tripo3d/008_winter_crescent_ring`）とする。
   - **プロンプト前処理（指・台座の混入防止・必須）**:
     - `F` 列のプロンプトに指・装着・アバターを連想させる語が含まれる場合、Tripo の中間 2D 画像生成で指ごと描画されるのを防ぐため、以下のように言い換えてから `tripo make` に渡す：
       - `finger ring` → `isolated jewelry ring`
       - `for wearing on a VR avatar finger`（および `wearing on ... finger` 系の表現）→ `with a completely empty, clean, hollow circular inner band opening`
       - `for VRChat and VRM avatars` → `as a standalone 3D game asset`
     - 単体リング指定が不足している場合は末尾に `Standalone floating ring in empty space, empty hollow center hole, product studio asset only, no finger, no hand, no skin, no stand.` を補う。
   - `D` 列の推奨ポリゴン数（最大 5,000 tris 以下）を踏まえ、既定で `-p face_limit=3000 -p pbr=true`（上限 5,000 以下）と、人体パーツ・台座を除外する `-p negative_prompt="finger, hand, skin, human, avatar, body parts, mannequin, stand, pedestal, ring box"` を付与する。`tripo_model` 指定があれば `--model <tripo_model>` を付与する。
   - **事前検証（必須・クレジット消費なし）**:
     ```bash
     tripo make "<sanitized_prompt>" -o tasks/tripo3d/<row_3digits>_<slug> -p face_limit=3000 -p pbr=true -p negative_prompt="finger, hand, skin, human, avatar, body parts, mannequin, stand, pedestal, ring box" --dry-run --json
     ```
     エラーがあればパラメータを修正して再検証する。
   - **本生成実行**:
     ```bash
     tripo make "<sanitized_prompt>" -o tasks/tripo3d/<row_3digits>_<slug> -p face_limit=3000 -p pbr=true -p negative_prompt="finger, hand, skin, human, avatar, body parts, mannequin, stand, pedestal, ring box" --json --yes --no-open
     ```
   - 終了コード別対応:
     - `0`: 出力された `preview.png` を `read_file` で視覚確認し、以下をすべてチェックする：
       1. **指・手・肌色オブジェクト・マネキン・台座・ディスプレイスタンドが混入していないこと**（指輪単体であること）
       2. **リング内径が空洞（貫通）になっていること**
       3. **形状の破綻や質感に大きな問題がないこと**
       すべて問題なければステータス `GLB生成済`、1 つでも問題があれば `要再生成` として具体的な懸念内容を備考に記録する。
     - `3` / `4`: 認証または残高エラーのため以降の行を即時中断する。
     - `5`: コンテンツポリシー違反として当該行に `失敗` と理由を書き戻し、次の行へ進む。
     - `6` / `7` / `9`: 当該行にエラー概要をメモし、一時エラー（`7` / `9`）の場合はステータスを `GLB化待ち` のまま残して次回再試行可能にする。
   - **シート書き戻し（`update_values`）**:
     - `range: "'Tripo 3D指輪素材'!H<row>:J<row>"`
     - `values: [["GLB生成済", "tasks/tripo3d/<row_3digits>_<slug>/model.glb", "<YYYY-MM-DD HH:MM> credits=<n> task_id=<id> <品質メモ>"]]`

### Step 4: 構造化サマリー出力
すべての処理完了後、応答の末尾に必ず以下の JSON コードブロックを出力する（監視スクリプトが解析して `tasks/logs/latest_summary.json` に保存するため）:

````markdown
```json
{
  "status": "ok",
  "checked_at": "YYYY-MM-DDTHH:MM:SS+09:00",
  "improve": {
    "unprocessed_found": 0,
    "processed": [
      {
        "row": 5,
        "action": "pr_created | skipped | failed",
        "pr_url": "",
        "branch": "",
        "note": ""
      }
    ]
  },
  "tripo": {
    "unprocessed_found": 0,
    "processed": [
      {
        "row": 8,
        "action": "generated | needs_retry | failed | skipped",
        "output_file": "",
        "credits_consumed": 0,
        "task_id": "",
        "note": ""
      }
    ]
  },
  "errors": []
}
```
````
