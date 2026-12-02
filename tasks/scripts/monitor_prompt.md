ワークスペーススキル `.agents/skills/gemini-tasks-sync/SKILL.md` を読み込み、その手順および `AGENTS.md` / `tasks/README.md` の規約に従って定期監視タスクを実行してください。

## 実行パラメータ
- **実行ID**: `{run_id}`
- **実行日時 (JST)**: `{run_at}`
- **Spreadsheet ID**: `{spreadsheet_id}`
- **対象フロー**: `{flow}`（`all`: フロー2・3両方 / `improve`: フロー2のみ / `tripo`: フロー3のみ）
- **フロー2 上限件数 (`max_prs`)**: `{max_prs}`
- **フロー3 上限件数 (`max_tripo`)**: `{max_tripo}`
- **Tripo モデル指定**: {tripo_model_instruction}
- **Tripo 出力先ディレクトリ**: `{tripo_out_dir}`
- **コード改善用ワークツリー**: {worktree_instruction}
- **実行モード**: {execution_mode_instruction}

## 重要な厳守事項
1. `.env` / `.env.key` / 認証 JSON ファイルには絶対にアクセスしないこと。
2. スプレッドシート操作は必ず `google-sheets` 公式 MCP サーバー経由で行い（旧 `gsheets` CLI は使用禁止）、破壊的ツール（`batch_clear_values` / `update_spreadsheet`）は絶対に実行せず、書き戻しは対象セルのみの狭範囲 `update_values` を使用すること。
3. 未処理行がないフローは何も変更せずにスキップすること。
4. 最後に必ずスキル定義の JSON サマリーブロック（```` ```json ... ``` ````）を出力すること。
