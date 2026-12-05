# 要求・要件（ドラフト）

MH-API Admin の要求と要件。実装の詳細は [02-spec.md](02-spec.md)、判断の理由は [adr/](adr/README.md)、決定済みの論点は [99-open-questions.md](99-open-questions.md)、実装前に確認する事実は [03-pre-implementation-checklist.md](03-pre-implementation-checklist.md) にある。

## 1. 背景

[MH-API](https://github.com/o-ga09/MH-API) は、モンスターハンターの非公式データ API（`https://api.mh-api.com/v1/`、LP は `https://mh-api.com/`）。オーナー個人が運営している。

現状の運用には次の課題がある。

- データ（モンスター・アイテム・武器・防具・スキルなど）の追加や修正は、SQL（`db/migrations`・`db/seed`）や手作業で行っている。MH-API 本体の API は参照（GET）のみで、書き込み手段がない
- API の死活や応答時間、稼働基盤（k3s クラスタ上の MH-API の Pod、DB など）の状態を1か所で見られない
- ゲームの画像や動画からデータを起こす作業が手入力で、手間と入力ミスが多い

### 既存システムの前提（MH-API の調査結果）

| 項目 | 内容 |
|---|---|
| 言語・構成 | Go。`cmd/api`（API）、`cmd/mcp`（MCP サーバー）、`cmd/agent`（Gemini を使うエージェント）、`cmd/migration` |
| API | `/v1` 配下に GET のみ: `/monsters`, `/monsters/{id}`, `/items`, `/items/{itemId}`, `/items/monster/{monsterId}`, `/weapons`, `/armors`, `/armors/{id}`, `/skills`, `/skills/{skillId}`, `/health`, `/health/db` |
| DB | MySQL（本番はクラスタ内の MySQL。infra の `manifests/mysql`、`mysql:8.0.28`、namespace `mysql`、service `mysql:3306`）。MH-API の `DATABASE_URL` は SealedSecret 内のため、接続先の詳細は infra から確認できていない。マイグレーションは `db/migrations`。テーブルは `monster`, `item`, `field`, `product`, `part`, `music`, `tribe`, `weakness`, `weapon`, `ranking`, `skill`, `skill_level`, `armor`, `armor_skill`, `armor_required_item` |
| 共通カラム | `id`（bigint auto increment）, `created_at`, `updated_at`, `deleted_at`（論理削除）。業務 ID は `monster_id` などの varchar |
| インフラ | 本番は自宅サーバーの k3s クラスタ（オーナー確認）。GitOps は ArgoCD、リポジトリは [o-ga09/infra](https://github.com/o-ga09/infra)。MH-API は namespace `mh-api`（Deployment `mh-api`、port 8080、メトリクス 9090）、`api.mh-api.com` は nginx Ingress + Cloudflare Tunnel（cloudflared）経由。infra には Prometheus（ServiceMonitor）・Grafana の定義もある。なお MH-API リポジトリの `terraform/` には GCP の Cloud Run（`stg-` 名）の定義があるが、本番ではない（オーナー確認） |
| ドキュメント | `doc/openapi/`（OpenAPI）、`doc/ER/er.drawio`、`doc/architecture/` |

> 調査した範囲のコードとマイグレーションに基づく。本番の実スキーマとの差分は未確認（[99-open-questions.md](99-open-questions.md)）。

## 2. 目的

1. MH-API のデータを、画面から安全に追加・更新・削除できるようにする
2. MH-API とその稼働基盤の状態を、1画面で把握できるようにする
3. ゲームの画像・動画から Vertex AI でデータを抽出し、確認して DB に登録できるようにする

### 成功の目安（案）

- SQL を手で書かずに、モンスター等のデータを更新できる
- 障害の兆候（API の停止、応答時間の悪化）に、オーナーが画面を開いて数十秒で気づける
- 画像1枚から登録候補を作るまでの手入力が、現状より減る

## 3. ユーザー

| ユーザー | 内容 |
|---|---|
| オーナー（o-ga09） | **唯一の利用者**。管理画面の全機能を使う |
| それ以外 | 利用不可。一般公開しない |

## 4. 機能要件

### 4.1 データ管理（F1）

| ID | 要件 |
|---|---|
| F1-1 | MH-API の各テーブル（モンスター、アイテム、武器、防具、スキルなど）の一覧・検索・詳細を表示できる |
| F1-2 | 各データを作成・更新できる。入力は項目ごとに検証する（必須、長さ、業務 ID の一意性） |
| F1-3 | 削除は論理削除（`deleted_at`）を基本とする。物理削除は別操作として分け、確認を挟む |
| F1-4 | 関連データ（例: モンスターと弱点・種族・フィールド・楽曲、防具とスキル・必要素材）を、親の画面から編集できる |
| F1-5 | 画像 URL（`image_url`）の項目には、R2 上の画像を選択・アップロードできる |
| F1-6 | 書き込みの前に、変更内容（差分）を確認できる |

### 4.2 ヘルス管理（F2）

F2-1〜F2-5 は最終的に目指す範囲。初期フェーズの範囲は F2-6 に記載する。実装状況: DB の疎通だけ API 接続済みで、それ以外は未接続（Issue #16）。

| ID | 要件 |
|---|---|
| F2-1 | `https://api.mh-api.com/v1/health` の死活と応答時間を k3s 上のサーバーが定期的（5 分間隔を想定）に取得し、現在の状態と履歴を画面に表示する（Vercel Cron は使わない。[ADR-0008](adr/0008-run-on-k3s-instead-of-vercel.md)。**未実装**。Issue #16）。後続フェーズで `/v1/health/db` なども対象にする |
| F2-2 | 本番 DB（クラスタ内 MySQL）の疎通と応答時間を表示する（疎通は実装済み: `GET /api/admin/health` の `db`（状態と応答時間）。履歴は未実装） |
| F2-3 | Cloudflare R2 の疎通（バケットへの読み取り）を表示する |
| F2-4 | k3s クラスタ上の MH-API（`mh-api` namespace の Pod / Deployment。API / MCP / agent）の稼働状態を表示する。取得方法は、クラスタ内の読み取り専用 ServiceAccount による Kubernetes API で取得できる（オーナー確認）。RBAC と実装は未着手 |
| F2-5 | Vertex AI の状態を表示する（後続フェーズ） |
| F2-6 | 初期フェーズの範囲は最小限: API の死活・応答時間、本番 DB（MySQL）への接続可否、R2 への到達可否、`mh-api` の Pod / Deployment の稼働状態（正常 / 異常のみ）。Vertex AI の状態・詳細メトリクスは後続フェーズ。異常は画面表示のみで、通知は行わない（[02-spec.md](02-spec.md) §5） |

### 4.3 抽出（F3）

| ID | 要件 |
|---|---|
| F3-1 | ゲームの画像・動画をアップロードでき、元ファイルは R2 に保存される |
| F3-2 | アップロードした素材から Vertex AI でデータ候補（例: モンスター名、弱点、武器の性能）を抽出する |
| F3-3 | 抽出結果は、画像と並べて確認・修正できる |
| F3-4 | 確認済みの結果を DB に登録できる。登録前にステージング（MH-API 本体と同じ DB 内の管理画面専用テーブル）で承認する。手入力の CRUD には承認を設けず確認ダイアログのみ（[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)） |
| F3-5 | 抽出ジョブの状態（待機・処理中・成功・失敗）と失敗理由を確認し、再実行できる |
| F3-6 | 動画はフレームを切り出さず、そのまま Vertex AI に渡して抽出する（[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)） |

### 4.4 認証（共通）

| ID | 要件 |
|---|---|
| A-1 | Google ログインでサインインする |
| A-2 | 許可リストに載ったオーナー本人のアカウントだけが、画面と API を使える |
| A-3 | 許可リスト外のアカウントは、ログイン後に拒否され、データへ一切到達できない |

## 5. 非機能要件

| 区分 | 要件 |
|---|---|
| セキュリティ | 本番 DB に直結するため、認証・認可をすべての画面・API（Route Handler）で検証する。DB・R2・Vertex AI（Google Cloud）の資格情報はサーバー側の環境変数のみに置き、ブラウザへ出さない |
| 非公開運用 | 自宅 k3s クラスタ上のコンテナ（`admin.mh-api.com`）で動かすが一般公開しない。認証は Google ログイン + 許可リストのみで、認証を外した環境を作らない。検索エンジンに載せない（`noindex`。`app/robots.ts`）。公開に近い経路を増やさない（[ADR-0008](adr/0008-run-on-k3s-instead-of-vercel.md)、[ADR-0001](adr/0001-nextjs-16-5-on-vercel-private.md)） |
| データ保護 | 本番データを書き換えるため、書き込み前の確認（差分表示）を必須にする。バックアップ・復元手段は本プロジェクトのスコープ外（オーナー確定） |
| 監査 | 書き込み操作の記録は最低限（日時・操作者・対象テーブル・主キー・操作種別。差分は取らない）。拡張は将来の課題。詳細は [02-spec.md](02-spec.md) §3.3 |
| 可用性 | 個人利用のため高可用性は求めない。MH-API 本体の稼働に影響を与えないことを優先する |
| 性能 | 一覧表示は数百〜数千件を想定し、ページングする。DB 接続数は MH-API 本体を圧迫しない範囲に抑える |
| コスト | Vertex AI・R2 の費用（自宅サーバーの電気代・回線は除く）を個人で負担できる範囲に収める。Vertex AI の使用量の上限は GCP 側の月額予算アラートで設定する |
| 保守性 | 画面は TypeScript（Next.js）、API は Go（GORM）。DB 変更は MH-API 本体のマイグレーションと整合させる（スキーマの正は MH-API 側。管理画面専用テーブルも MH-API の PR で管理する。[ADR-0009](adr/0009-migrations-managed-in-mh-api-repo.md)） |
| 言語 | UI・ドキュメントは日本語 |

## 6. スコープ外

- 一般ユーザー向けの機能、複数ユーザー、ロール管理
- MH-API 本体（`api.mh-api.com`）の機能変更・認証追加
- 公開 API・LP の更新
- MH-API 本体のスキーマ変更（DDL）の実行。マイグレーションは MH-API 本体のリポジトリで行う（管理画面専用テーブルの本番への追加も MH-API の PR。このリポジトリはマイグレーションを持たない。[ADR-0009](adr/0009-migrations-managed-in-mh-api-repo.md)）
- k3s クラスタ・ArgoCD・Terraform などによるインフラ変更、デプロイ操作（ヘルスの**表示**のみ行う）
- 本番 MySQL のバックアップ・復元手段の整備（オーナー確定でスコープ外）
- 抽出結果を無確認で自動登録すること
- ゲームの画像・動画・データの配布（元素材は R2 の非公開領域に保管し、公開しない）
- 異常の通知（Slack・メールなど）。ヘルスは画面表示のみで、通知手段は作らない
- モバイルアプリ

## 7. 前提・制約

- 技術: Next.js 16.5（standalone 出力、Go Route Handlers）、Go + GORM、Cloudflare R2、MySQL（クラスタ内）、Vertex AI（未実装）。自宅 k3s クラスタ上のコンテナで動かす（ArgoCD、GHCR。[ADR-0008](adr/0008-run-on-k3s-instead-of-vercel.md)）
- 本番のクラスタ内 MySQL に、クラスタ内から直接つなぐ（Read / Write のユーザーを分ける。[ADR-0003](adr/0003-direct-production-mysql-access.md)。Cloudflare Tunnel + Access は使わない）
- 権利面: ゲームの画像・動画は著作権のある素材。個人の管理用途に限る。MH-API は非公式プロジェクトである
