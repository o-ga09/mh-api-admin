# 実装前チェックリスト

実装を始める前に、事実として確認する項目。決定が要る論点ではなく、調べて確かめる作業なので、[99-open-questions.md](99-open-questions.md) とは分けている。確認できたらチェックを入れ、結果を該当する ADR・仕様に反映する。

## 確認項目

- [ ] **本番の実スキーマ（旧 Q7）**: 調べたのは MH-API の `db/migrations` のみ。本番 TiDB の実スキーマと突き合わせる
  - [ ] 列名の誤字 `weapon.rarerity` / `weapon.shapness`、`part.decription`、`weakness.aprt_id` を、画面の表示名でどう扱うか（列名そのままか、正しい表示名か）を決めて [02-spec.md](02-spec.md) §3.1 に反映する
  - [ ] migration にない列・テーブルが本番にないか確認する
- [ ] **TiDB Cloud のバックアップ・復元手段（旧 Q8）**: バックアップ機能の利用可否、保持期間、復元手順を確認する（書き込み事故への備え。[ADR-0003](adr/0003-direct-production-tidb-access.md)）
- [ ] **本番 Cloud Run（旧 Q9）**: 本番サービス名を確認する（Terraform にあるのは `stg-mh-api` / `stg-mh-mcp` / `stg-mh-agent`）。状態取得（Cloud Run Admin API）に必要な IAM 権限を確認する
- [ ] **`gemini-4-hydrogen`（旧 Q10）**: Vertex AI の Model Garden / 公式ドキュメントで、次を確認する。モデルの仕様は、サードパーティの記事に基づく情報のため（[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)）
  - [ ] モデル ID が `gemini-4-hydrogen` であること
  - [ ] 利用可能なリージョン
  - [ ] 動画・画像入力と structured output（JSON スキーマ指定）への対応
  - [ ] 入力トークン上限（動画の長さの目安に使う）
- [ ] **Vercel の Go ランタイム（旧 Q16）**: 公式ドキュメントで、次を確認する（[ADR-0006](adr/0006-db-access-via-go-gorm-functions.md)）。結果次第で ADR-0006 を見直す
  - [ ] 実行形態（`api/` 配下の Go 関数など）
  - [ ] 実行時間の上限（抽出ジョブの同期実装に収まるか。[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)）
  - [ ] サーバーレスでの DB 接続管理（接続数、コールドスタート、TiDB の接続上限）
  - [ ] Vercel Cron（5 分間隔）の利用条件（プランによる制限）

## 実装時に決める細目

決定が要る論点ではなく、実装の中で詰める細目。

- TiDB の権限付与（GRANT）の手順（[ADR-0003](adr/0003-direct-production-tidb-access.md)）
- 管理画面専用スキーマのテーブル定義（ステージング、監査、ヘルス履歴）とヘルス履歴の保持期間
- Vercel から Vertex AI・Cloud Run API を呼ぶ認証方式
- 許可リストでの `sub` の紐づけ手順（[ADR-0002](adr/0002-google-login-allowlist.md)）
- R2 の署名付き URL の有効期限、ディレクトリ名（[ADR-0005](adr/0005-store-source-media-in-r2.md)）
