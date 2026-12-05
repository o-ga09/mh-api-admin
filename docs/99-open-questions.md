# 未解決事項

**未解決なし**（2026-12-03 時点。オーナー承認済み）。

決めるべき論点は、すべて決定して ADR・仕様に反映した（2026-12-03 に、本番は Cloud Run + TiDB ではなく自宅 k3s クラスタ上の MySQL という前提の訂正を反映済み。[ADR-0003](adr/0003-direct-production-mysql-access.md)。2026-12-05 に、Vercel をやめて k3s 上で動かすこと、マイグレーションを MH-API の PR で管理することを反映済み。[ADR-0008](adr/0008-run-on-k3s-instead-of-vercel.md)、[ADR-0009](adr/0009-migrations-managed-in-mh-api-repo.md)）。実装前に事実を確認する項目は、[03-pre-implementation-checklist.md](03-pre-implementation-checklist.md) に移した。新しく決め切れない点が出たら、この文書の「未解決」に追記する。

## 解決済み

| # | 論点 | 決定 | 決定先 |
|---|---|---|---|
| Q1 | 動画のフレーム抽出方式 | Vertex AI（Gemini）に動画をそのまま渡す。フレームは切り出さない | [ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md) |
| Q2 | ヘルス通知手段 | 通知は不要。画面表示のみ。定期実行は作らず、画面表示のたびにオンデマンドで取得する（Vercel Cron は使わない。[ADR-0008](adr/0008-run-on-k3s-instead-of-vercel.md)）。通知手段（Slack 等）は作らない（スコープ外） | [02-spec.md](02-spec.md) §5, [01-requirements.md](01-requirements.md) F2-6・スコープ外 |
| Q3 | 書き込みの監査ログ | 最低限で決定、拡張は将来。日時・操作者（Google アカウント）・対象テーブル・主キー・操作種別を、管理画面専用テーブル（`audit_log`。MH-API 本体と同じ DB）に記録する。差分は取らない | [02-spec.md](02-spec.md) §3.3 |
| Q4 | ステージング承認の要否 | 抽出結果は承認を挟む。置き場は MH-API 本体と同じ DB 内の管理画面専用テーブル（当初は別スキーマ案。2026-12-05 に取り消し。ADR-0010）。手入力の CRUD は確認ダイアログのみ | [ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)、[ADR-0010](adr/0010-admin-tables-in-mh-api-database.md) |
| Q5 | ORM / DB クライアント | Go + GORM。Next.js は UI、DB アクセスは Go の関数 | [ADR-0006](adr/0006-db-access-via-go-gorm-functions.md) |
| Q6 | Read / Write 接続の分離 | DB ユーザーを読み取り専用と書き込み用に分ける。通常は読み取り専用、書き込み時だけ書き込み用 | [ADR-0003](adr/0003-direct-production-mysql-access.md) |
| Q9 | ヘルス取得対象 | 最小限: API の死活・応答時間、DB（MySQL）接続可否、R2 到達可否、`mh-api` の Pod / Deployment の正常 / 異常。Vertex AI の状態・詳細メトリクスは後続フェーズ。Pod の状態はクラスタ内の読み取り専用 ServiceAccount で取得する（RBAC は未作成。実装前チェックリスト） | [02-spec.md](02-spec.md) §5 |
| Q10 | Vertex AI のモデルと抽出スキーマ | モデルは `gemini-4-hydrogen`、出力は JSON スキーマ指定、対象素材は既存データ種別すべて。JSON スキーマは実装時に DB テーブルから導出。使用量の上限は GCP の月額予算アラートに加え、アプリ側で 24 時間あたりのジョブ数（`EXTRACT_DAILY_LIMIT`）を制限する。モデル ID・リージョンは公式ドキュメントで確認済み（実装前チェックリスト。実機は未確認） | [ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md) |
(adr/0001-nextjs-16-5-on-vercel-private.md)（ADR-0008 で置き換え。非公開の方針は引き継ぐ）, [ADR-0002](adr/0002-google-login-allowlist.md) |
| Q12 | R2 の構成 | 非公開バケット1つ（`mh-api-admin-media`）、素材種別ごとにディレクトリを分ける。配信は署名付き URL | [ADR-0005](adr/0005-store-source-media-in-r2.md) |
| Q13 | 許可リストの持ち方 | 環境変数にメールアドレスを持たせる。Google アカウントの識別には `sub` を使う | [ADR-0002](adr/0002-google-login-allowlist.md) |
| Q14 | 抽出ジョブの実行基盤 | 決定: k3s の常駐プロセスなので、DB のジョブ行 + サーバー内のワーカー goroutine による非同期実行（2026-12-05。[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md) の「実装」）。元の決定: まず同期で実装し、動画で関数の制限を超えたら非同期に切り出す | [ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md) |
| Q15 | MH-API 本体との関係・バリデーションの重複 | バリデーションは管理画面側（Go）に持ち、MH-API 本体は変更しない。食い違う場合は管理画面側を本体に合わせる | [ADR-0003](adr/0003-direct-production-mysql-access.md) |

## 実装前チェックリストへ移したもの

事実の確認で足りるため、未解決ではなく（TiDB のバックアップ・復元手段はオーナー確定でスコープ外のため、対象から外した） [03-pre-implementation-checklist.md](03-pre-implementation-checklist.md) で管理する。

| # | 内容 |
|---|---|
| Q7 | 本番の実スキーマ確認（列名の誤字の表示名の扱いを含む） |
| Q9（残り） | Pod / Deployment の状態の取得方法 |
| Q10（残り） | `gemini-4-hydrogen` のモデル ID とリージョン提供 |
| Q16 | ~~Vercel 上での `route.go`（Go Route Handlers）の対応・実行時間・DB 接続管理~~ → Vercel をやめたため解決済み（[ADR-0008](adr/0008-run-on-k3s-instead-of-vercel.md)） |
| （新規） | ~~Vercel から MySQL へ Cloudflare Tunnel 経由で直接つなげるか~~ → つなげないため k3s 上で動かす（解決済み）。MH-API の実際の接続先 DB の実体は `mh-api-db`（本番の Deployment の設定。実スキーマは未確認） |
