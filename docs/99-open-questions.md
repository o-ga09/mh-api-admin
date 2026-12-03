# 未解決事項

決め打ちしていない点の一覧。決まったら ADR か仕様に反映し、ここから消す（または「解決済み」へ移す）。

## 未解決

| # | 論点 | 選択肢・メモ | 関連 |
|---|---|---|---|
| Q2 | ヘルス通知手段 | Slack / メール / Discord / 画面表示のみ。通知する条件（連続失敗回数、応答時間のしきい値）と、定期実行の方法（Vercel Cron、Cloud Scheduler、外部監視）も未決 | F2-6 |
| Q3 | 書き込みの監査ログ | 取るか、取るなら保存先（本番 TiDB に監査テーブルを足すか、別の保存先か）と粒度（差分まで残すか）。本番 DB にテーブルを足す場合は MH-API 側のマイグレーションが要る | F1, 非機能「監査」 |
| Q5 | ORM / DB クライアントの選定 | Drizzle / Prisma / Kysely / `mysql2` 直接など。TiDB（MySQL 互換）との相性、Vercel（サーバーレス）での接続管理、既存スキーマからの型生成（introspection）を比べる | [ADR-0003](adr/0003-direct-production-tidb-access.md) |
| Q7 | 本番スキーマと migration の差分 | 調べたのは MH-API の `db/migrations` のみ。本番の実スキーマ（`weapon` の列名の綴り `rarerity` / `shapness`、`part.decription`、`weakness.aprt_id` などの誤字の扱いを含む）を確認し、管理画面での表示名を決める | F1 |
| Q8 | 本番 TiDB のバックアップ・復元手段 | 書き込み事故に備える。TiDB Cloud のバックアップ機能の利用可否と、復元手順 | 非機能「データ保護」 |
| Q9 | ヘルス取得対象の詳細 | Cloud Run は現状 `stg-` 名のサービスが Terraform にある。本番サービス名と、状態の取得方法（Cloud Run Admin API / Cloud Monitoring）、必要な IAM 権限 | F2-4, F2-5 |
| Q10 | Vertex AI のモデルと抽出スキーマ | **決定済み**: ① モデルは `gemini-4-hydrogen`（オーナー表記「Grmini4Hydrogen」）、② 出力は JSON スキーマ指定、③ 抽出対象素材は最初から MH-API の既存データ種別すべて（[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)）。**未解決**: (a) 素材ごとの抽出項目・JSON スキーマ、(b) 使用量の上限、(c) モデル ID・リージョン提供の実機確認（出典がサードパーティの記事のため、Vertex AI の Model Garden / 公式ドキュメントで、モデル ID `gemini-4-hydrogen`、動画・画像入力と structured output への対応、利用可能リージョンを実装前に確認する） | F3-2 |
| Q11 | Vercel の非公開運用の具体策 | アプリ側の許可リストだけで足りるか、Vercel の保護機能（Deployment Protection など。プランにより使える範囲が違う）も重ねるか。プレビュー環境の扱い | [ADR-0001](adr/0001-nextjs-16-5-on-vercel-private.md) |
| Q12 | R2 の構成 | バケット名、ディレクトリ構成（素材の種類ごと）、既存の MH-API の画像（`image_url` の保存先）との関係、非公開素材の配信方法（署名付き URL） | [ADR-0005](adr/0005-store-source-media-in-r2.md) |
| Q13 | 許可リストの持ち方 | 環境変数（メールアドレス）か、DB か。Google アカウントの識別に email と sub のどちらを使うか | [ADR-0002](adr/0002-google-login-allowlist.md) |
| Q14 | 抽出ジョブの実行基盤 | Vercel の関数の実行時間内で収まるか。長い処理は非同期ジョブ（キュー、Cloud Run Jobs など）にするか | F3 |
| Q15 | MH-API 本体の API との関係 | 管理画面が DB に直結する以上、本体の API（GET のみ）とは独立する。本体に管理用の書き込み API を足す案は取らないが、DB のロジック（バリデーション）の重複をどう防ぐか | [ADR-0003](adr/0003-direct-production-tidb-access.md) |

## 解決済み

| # | 論点 | 決定 | 関連 |
|---|---|---|---|
| Q4 | ステージング承認の要否 | **挟む**（オーナー承認 2026-12-03）。画像・動画の抽出結果は、確認・承認してから本番に反映する。ステージングの置き場は、同じ TiDB クラスタ内の管理画面専用の別スキーマ。手入力の CRUD には承認フローを設けず、確認ダイアログのみ | F3-4, [ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md) |
| Q6 | Read / Write 接続の分離方法 | **DB ユーザーを読み取り専用と書き込み用に分ける**（オーナー承認 2026-12-03）。通常は読み取り専用で動き、書き込み時だけ書き込み用を使う | F1, [ADR-0003](adr/0003-direct-production-tidb-access.md) |
| Q1 | 動画のフレーム抽出方式 | **Vertex AI（Gemini）に動画をそのまま渡す**（オーナー承認 2026-12-03）。フレームの切り出しは行わない | F3-6, [ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md) |
