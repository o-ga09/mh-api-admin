# 仕様たたき台（ドラフト）

[01-requirements.md](01-requirements.md) をもとにした仕様の初案。画面とデータの流れを固める目的で、確定ではない。決定済みの論点は [99-open-questions.md](99-open-questions.md)、実装前に確認する事実は [03-pre-implementation-checklist.md](03-pre-implementation-checklist.md) を参照。

## 1. 全体構成

```
[オーナーのブラウザ]
      │ HTTPS（Google ログイン）  admin.mh-api.com
      ▼
[自宅 k3s クラスタ: Pod mh-api-admin（Next.js 16.5 standalone、port 3000）]（[ADR-0008](adr/0008-run-on-k3s-instead-of-vercel.md)）
      │  UI（Auth.js で認証）→ 中継 `/api/proxy/**`（セッション検証 + HMAC 署名）
      │  → 同じプロセスの Go Route Handlers（`app/api/admin/**/route.go`。エンドポイントごとのファイル。[ADR-0006](adr/0006-db-access-via-go-gorm-functions.md)。実験機能）
      ├──► クラスタ内 MySQL（`mysql.mysql.svc.cluster.local:3306`。MH-API の本番 DB）… データ管理・ステージング・監査・素材メタデータ（Read / Write のユーザーを分ける）
      ├──► Cloudflare R2                      … 元画像・動画。署名付き URL の発行（実装済み）
      ├──► Vertex AI                          … 抽出（実装済み。サーバー内のワーカーが R2 の素材を inline で渡す。実機未確認。Issue #15）
      ├──► api.mh-api.com/v1/health ほか      … ヘルス（外形監視。Issue #16）
      └──► k8s API（Pod の ServiceAccount、読み取り専用）で mh-api の Pod / Deployment の状態 … ヘルス（Issue #16）
```

- 構成は「Next.js = UI、DB アクセス = Go（GORM）の関数」（[ADR-0006](adr/0006-db-access-via-go-gorm-functions.md)）。`route.go` は Next.js 16.5 の実験機能で、`next build` が全 `route.go` を 1 つの Go 実行ファイルにまとめる。実行時に Go のツールチェーンは要らない（Dockerfile の builder だけが Go を持つ）
- ブラウザは Go の API を直接呼ばない。画面は同一オリジンの `/api/proxy/**` を呼び、中継がセッションと許可リストを検証して、署名ヘッダー付きで `ADMIN_API_BASE_URL`（本番は `http://127.0.0.1:3000`、同じ Pod 内）の `/api/admin/**` へ渡す
- DB・R2・Vertex AI へのアクセスはすべてサーバー側（Go の関数、または Next.js のサーバー処理）で行い、ブラウザからは行わない（署名付き URL への PUT / GET だけブラウザが直接行う）
- 認証の検証は各サーバー処理の入口で行う（画面の出し分けだけに頼らない）。Go 側でも署名と許可リストを検査する

## 2. 画面一覧

| # | 画面 | パス（案） | 内容 | 要件 |
|---|---|---|---|---|
| S0 | ログイン | `/login` | Google ログイン。許可リスト外は拒否メッセージ | A-1〜3 |
| S1 | ダッシュボード | `/` | ヘルスの要約、直近の抽出ジョブ、承認待ち件数 | F2, F3 |
| S2 | データ一覧 | `/data/[table]` | テーブル別の一覧・検索・ページング（monster, item, weapon, armor, skill ほか） | F1-1 |
| S3 | データ詳細・編集 | `/data/[table]/[id]` | 詳細表示、編集フォーム、関連データの編集、差分確認、論理削除 | F1-2〜6 |
| S4 | データ新規作成 | `/data/[table]/new` | 新規入力フォーム | F1-2 |
| S5 | ヘルス | `/health` | 項目別の状態・応答時間・取得時刻・失敗理由、Deployment / Pod の状態（履歴は後続フェーズ） | F2 |
| S6 | 素材（アップロード） | `/extract/upload` | 画像・動画のアップロード、抽出の開始 | F3-1, F3-2 |
| S7 | 抽出ジョブ一覧 | `/extract/jobs` | ジョブの状態・失敗理由・再実行 | F3-5 |
| S8 | 抽出結果レビュー | `/extract/jobs/[id]` | 元素材と抽出結果を並べて表示。修正・承認・却下 | F3-3, F3-4 |
| S9 | 承認待ち（ステージング） | `/staging` | 本番反映前の抽出結果の一覧・承認・却下・反映操作 | F3-4 |
| S11 | CSV 取り込み | `/import` | データ種別ごとの CSV を承認待ちへ登録し、ジョブ単位で一括承認（[07-csv-import.md](07-csv-import.md)） | F3-4 |
| S10 | 監査ログ | `/audit` | 書き込み履歴（日時・操作者・対象・操作種別）の一覧 | §3.3 |

## 3. データ管理

### 3.1 対象テーブル（MH-API の `db/migrations` より）

| テーブル | 業務 ID | 主な項目 | 関連 |
|---|---|---|---|
| `monster` | `monster_id` | name, name_en, another_name, description, element | field, product, part, music, tribe, weakness, ranking, item |
| `item` | `item_id` | name, image_url, monster_id | monster |
| `field` | `field_id` | name, image_url | monster |
| `product` | `product_id` | name, publish_year, total_sales | monster |
| `part` | `part_id` | decription（綴りは現行のまま） | monster |
| `music` | `music_id` | name, url | monster |
| `tribe` | `tribe_id` | name_ja, name_en, description | monster |
| `weakness` | （`id`） | fire, water, lightning, ice, dragon, slashing, blow, bullet, first/second_weak_attack, first/second_weak_element | monster |
| `ranking` | （`id`） | ranking, vote_year | monster |
| `weapon` | `weapon_id` | name, image_url, rarerity, attack, element_attack, shapness, critical, description, skill_1, skill_2 | — |
| `skill` / `skill_level` | `skill_id` / `skill_level_id` | name, description / level, description | skill → skill_level |
| `armor` | `armor_id` | name, slot, defense, 各属性耐性 | armor_skill, armor_required_item |
| `armor_skill` | （`id`） | skill_id, skill_name | armor |
| `armor_required_item` | （`id`） | item_id, item_name | armor |

共通: `id`, `created_at`, `updated_at`, `deleted_at`。

### 3.2 書き込みの流れ

1. フォーム入力 → サーバー側で検証（型・必須・長さ・業務 ID の一意性・外部キーの存在）
2. 現在値との差分を画面に表示（F1-6）
3. 確認操作で書き込み。書き込み用の接続は、この段階でのみ使う（[ADR-0003](adr/0003-direct-production-mysql-access.md)）
4. 書き込みはトランザクションにまとめる（親と関連テーブルを同時に更新するとき）
5. `updated_at` を更新する。削除は `deleted_at` を設定する
6. 監査ログに記録する（§3.3）

注意: MH-API 本体の参照クエリは `deleted_at` を考慮している前提。管理画面側でも論理削除済みの行を既定で隠し、切り替えで表示できるようにする。

### 3.3 監査ログ（最低限）

最低限の定義はオーナー承認済み（2026-12-03）。

- 書き込み操作ごとに、次を管理画面専用テーブル（`audit_log`。MH-API 本体と同じ DB）に記録する: 日時、操作者（Google アカウント）、対象テーブル、主キー、操作種別（作成 / 更新 / 削除）
- 変更前後の値（差分）は取らない
- 差分の記録、抽出結果の承認操作の詳細などへの拡張は将来の課題
- 監査テーブルは、ステージングなどの管理画面専用テーブルと同じく MH-API 本体と同じ DB に置く。定義は MH-API 本体の PR で管理する（[ADR-0010](adr/0010-admin-tables-in-mh-api-database.md)、[ADR-0009](adr/0009-migrations-managed-in-mh-api-repo.md)）

## 4. 抽出フロー

```
[アップロード]
   画像 / 動画 ──► R2（元素材。非公開）
                    │
                    ▼
        [動画の場合] フレームは切り出さず、動画をそのまま渡す（ADR-0004）
                    │
                    ▼
        [Vertex AI（Gemini）] 画像 / 動画（＋プロンプト＋出力 JSON スキーマ）
                    │  ► 抽出候補（JSON）
                    ▼
        [抽出結果レビュー S8]
           元素材と候補を並べて表示 → オーナーが修正
                    │
        ▼
  [ステージング]（MH-API 本体と同じ DB 内の管理画面専用テーブル）
   承認 / 却下
        │ 承認
        ▼
  検証 → 本番 MySQL へ登録（Write 用接続）
```

### 4.1 抽出ジョブの状態

`uploaded`（待機）→ `extracting`（抽出中）→ `extracted`（レビュー待ち）。途中で `failed`（理由を保持。再試行で `uploaded` に戻る）になる。これらは DB の `extraction_job.status` に保存する。候補（ステージング）が全件レビュー済みになると、API の応答では `registered`（1 件以上を本番へ反映）または `rejected`（全件却下）として返す（導出。保存しない）。承認は本番への反映と同時なので `approved` の状態はない（[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)）。

### 4.2 抽出データ（案）

- ジョブ（`extraction_job`）: id、素材（`media_asset.id`）、対象テーブル（下記）、ヒント（note）、状態、使用モデル（`gemini-4-hydrogen`）、実行回数、失敗理由、候補の数、トークン数、作成者・作成日時。素材の R2 キー・種類は素材（`media_asset`）が持つ。実行は DB のジョブ行を拾うサーバー内のワーカー（API は `/api/admin/extraction/jobs`。[openapi.yaml](api/openapi.yaml)）
- 抽出対象テーブル: 最初から §3.1 の全データ種別（monster, item, field, product, part, music, tribe, weakness, ranking, weapon, skill / skill_level, armor ほか）に対応する（[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)）。素材ごとの JSON スキーマは、実装時に DB テーブル（`db/migrations`）から導出する
- 候補（`staging_item`）: ジョブ id（`job_id` = ジョブ id の 10 進文字列）、抽出した JSON（`extracted`）、修正後の JSON（`corrected`。`PUT /api/admin/staging/{id}/corrected`）、検証エラー（`validation_errors`。修正の保存のたびに再計算）
- ステージングの保存先は、MH-API 本体と同じ DB 内の管理画面専用テーブル（[ADR-0010](adr/0010-admin-tables-in-mh-api-database.md)。別スキーマ案は取り消し。ADR-0004）。承認時のステージングから本番テーブルへの反映・状態更新・監査ログは、同じ DB なので同一トランザクションでできる。テーブル定義は `internal/model/admin.go`（`staging_item` / `audit_log` / `media_asset`）。監査ログの保存先は同じ DB の `audit_log`（§3.3）。管理画面専用テーブル名に命名規則（プレフィックス）はなく、MH-API 本体のテーブルとの衝突は要確認（ADR-0010）
- 手入力の CRUD はステージングを通さず、確認ダイアログ（差分表示）のみで書き込む

### 4.3 登録時の検証

- 抽出結果は信用せず、手入力と同じ検証を通す
- 既存データとの重複（同名のモンスターなど）を警告する
- 登録は手入力の書き込みと同じ経路（§3.2）を通す

## 5. ヘルス項目

**最小限（初期フェーズ。オーナー承認済み 2026-12-03）**

| 区分 | 項目 | 取得方法（案） | 表示 |
|---|---|---|---|
| API | `api.mh-api.com` の死活・応答時間（`GET /v1/health`） | HTTP。ステータスと応答時間 | 状態、応答時間 |
| DB | 本番 DB（MySQL）への接続可否 | `SELECT 1`（読み取り用接続） | 状態 |
| ストレージ | R2 への到達可否 | バケットへの HEAD / List | 状態 |
| 実行基盤 | `mh-api` namespace の Pod / Deployment の状態 | k3s 上の Pod の ServiceAccount で Kubernetes API を読み取り専用で GET（`deployments` と `pods`。RBAC は infra リポジトリで定義）。クラスタ外（ローカル開発）は「未接続」 | 正常 / 異常のみ |

**後続フェーズ**（初期フェーズでは作らない）

| 区分 | 項目 | 取得方法（案） |
|---|---|---|
| API | `/v1/health/db`、代表的な参照 API（例: `/v1/monsters`）、LP（`https://mh-api.com/`） | HTTP |
| 実行基盤 | リクエスト数・エラー率・レイテンシなどの詳細メトリクス、リビジョン | 取得方法は実装前に確認（infra には Prometheus の ServiceMonitor がある） |
| AI | Vertex AI の状態 | 軽量なリクエストの成否、または Google Cloud のステータス |

- 判定: 最小限では 正常 / 異常 の2段階。「遅い（しきい値超え）」の3段階目としきい値は後続フェーズ
- 取得: 定期実行は作らない（Vercel Cron も使わない。[ADR-0008](adr/0008-run-on-k3s-instead-of-vercel.md)）。画面を開くたびに管理 API（`GET /api/admin/health`）がオンデマンドで取得し、結果は 30 秒（`HEALTH_CACHE_TTL`）だけ使い回す。通知は行わない（画面表示のみ）
- 取得できない項目: R2 の接続情報が無ければ「未設定」、クラスタ外で Kubernetes API に届かなければ「未接続」と示す。モックの値や前回の値で状態を偽らない
- 履歴: 今回は保存しない（応答時間の推移・取得履歴は後続フェーズ。必要になれば別 Issue。保存先は管理画面専用テーブル）
- Pod / Deployment の状態: Ready な Pod が希望数に満たない Deployment を「異常」とする。全体の状態は Deployment で決め、Pod は一覧表示（Job の完了済み Pod は正常）。ServiceAccount と RBAC（`mh-api` namespace の Pod / Deployment の get / list のみ）は infra 側（o-ga09/infra#29）

## 6. 認証・認可

- Google ログイン後、サーバー側でメールアドレス（または sub）を許可リストと照合する
- 一致しなければセッションを作らない（または破棄する）
- すべてのサーバー処理で認可を検証する。詳細は [ADR-0002](adr/0002-google-login-allowlist.md)

## 7. 環境変数

実装済み。一覧と説明は `.env.example`、読み込みは `internal/config/config.go`（Go）、`auth.ts` / `lib/api/proxy.ts`（Next.js）。値はリポジトリに置かず、本番は infra の SealedSecret `mh-api-admin-secret`（`manifests/mh-api-admin/sealed-secret.yaml`）と Deployment の `env` で渡す。

| 区分 | 変数 | 本番での渡し方 |
|---|---|---|
| 認証（Auth.js） | `AUTH_SECRET`、`AUTH_GOOGLE_ID`、`AUTH_GOOGLE_SECRET`、`AUTH_URL`、`AUTH_TRUST_HOST` | `AUTH_URL=https://admin.mh-api.com` と `AUTH_TRUST_HOST=true` は Deployment の値、他は SealedSecret |
| 認証（署名・許可リスト） | `AUTH_SHARED_SECRET`（32 文字以上）、`ALLOWED_EMAILS` / `ALLOWED_SUBS`（どちらか必須）、`AUTH_MAX_SKEW`（既定 5m） | SealedSecret（本番は `ALLOWED_EMAILS` のみ設定されている） |
| DB | `DB_HOST`、`DB_PORT`、`DB_NAME`、`ADMIN_DB_NAME`（既定 `mh_admin`。本番は `DB_NAME` と同じ値）、`DB_READ_USER` / `DB_READ_PASSWORD`、`DB_WRITE_USER` / `DB_WRITE_PASSWORD`、`DB_TLS`（既定 false）、`DB_READ_MAX_CONNS` / `DB_WRITE_MAX_CONNS` / `DB_CONN_MAX_LIFETIME` | ホスト・DB 名は Deployment の値（`mysql.mysql.svc.cluster.local`、`mh-api-db`）、ユーザー・パスワードは SealedSecret。Cloudflare Access のサービストークンは使わない |
| R2 | `R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET`（既定 `mh-api-admin`）、`R2_UPLOAD_URL_TTL`、`R2_VIEW_URL_TTL`、`R2_MAX_IMAGE_BYTES`、`R2_MAX_VIDEO_BYTES` | 接続情報 3 つは SealedSecret。3 つとも空なら素材の API は 503 |
| ヘルス | `HEALTH_API_URL`（既定 `https://api.mh-api.com/v1/health`）、`HEALTH_K8S_NAMESPACE`（既定 `mh-api`）、`HEALTH_CACHE_TTL`（既定 30s）、`HEALTH_TIMEOUT`（既定 5s） | 既定値のまま使う（Kubernetes API は Pod の ServiceAccount から自動で読む） |
| 管理 API の呼び出し | `ADMIN_API_BASE_URL`、`ADMIN_API_TIMEOUT_MS`（既定 15000） | `http://127.0.0.1:3000`（同じ Pod）|
| 開発 | `NEXT_PUBLIC_API_MOCKING=enabled`（MSW。本番ビルドでは無効）、`TEST_MYSQL_ADDR` / `TEST_MYSQL_ROOT_PASSWORD`（go test） | — |
| コンテナ | `PORT=3000`、`HOSTNAME=0.0.0.0`（Dockerfile） | — |
| Google Cloud（Vertex AI） | `VERTEX_PROJECT`（未設定なら抽出ジョブの作成は 503）、`VERTEX_LOCATION`（既定 `global`）、`VERTEX_MODEL`（既定 `gemini-4-hydrogen`）、`VERTEX_THINKING_LEVEL`（任意）、`GOOGLE_APPLICATION_CREDENTIALS`（サービスアカウントキー JSON のパス。SDK が読む） | プロジェクト・ロケーション・モデルは Deployment の値。キー JSON は SealedSecret をファイルとしてマウントし、`GOOGLE_APPLICATION_CREDENTIALS` でパスを指す（infra PR）。実機未確認 |
| 抽出ジョブ | `EXTRACT_CONCURRENCY`（既定 1）、`EXTRACT_DAILY_LIMIT`（24 時間あたりのジョブ数。既定 50）、`EXTRACT_MAX_INPUT_BYTES`（既定 50 MiB。上限 256 MiB）、`EXTRACT_TIMEOUT`（10m）、`EXTRACT_MAX_ATTEMPTS`（3）、`EXTRACT_POLL_INTERVAL`（5s）、`EXTRACT_RETRY_BACKOFF`（5s）、`EXTRACT_HEARTBEAT_INTERVAL`（30s）、`EXTRACT_STALE_AFTER`（2m）、`EXTRACT_SHUTDOWN_GRACE`（15s） | 既定値のまま使う |
