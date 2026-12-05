# 実装前チェックリスト

実装を始める前に、事実として確認する項目。決定が要る論点ではなく、調べて確かめる作業なので、[99-open-questions.md](99-open-questions.md) とは分けている。確認できたらチェックを入れ、結果を該当する ADR・仕様に反映する。

> 2026-12-05: 管理画面を Vercel ではなく自宅 k3s クラスタ上のコンテナで動かすことにした（[ADR-0008](adr/0008-run-on-k3s-instead-of-vercel.md)）。Vercel と Cloudflare Tunnel に関する項目は解決済みとして「解決済み」に移した。マイグレーションは MH-API リポジトリの PR で管理する（[ADR-0009](adr/0009-migrations-managed-in-mh-api-repo.md)）。

## 確認項目（未確認）

コードや infra のマニフェストから確認できないもの。

### DB・マイグレーション

- [ ] **管理画面専用テーブルを MH-API リポジトリへ追加する PR**: `audit_log` / `staging_item` / `media_asset`（定義の元は `internal/model/admin.go`）。本番にテーブルが無いと、ステージング・監査・素材の API は動かない。ヘルス履歴のテーブルは、保存先と保持期間を決めてから（[04-migrations.md](04-migrations.md)）
- [ ] **管理画面専用テーブル名が MH-API 本体のテーブルと衝突しないか**: 管理画面専用テーブルは MH-API 本体と同じ DB（`mh-api-db`）に置く（解決済み。[ADR-0010](adr/0010-admin-tables-in-mh-api-database.md)）。名前は `audit_log` / `staging_item` / `media_asset` でプレフィックスなどの命名規則がない。本番に同名のテーブルがないこと、MH-API 本体が将来同名を使わないことを確認し、必要ならプレフィックスを付けるか決める（決め打ちしない）
- [ ] **Read / Write ユーザーの作成と GRANT**: `internal/testdb/grants.sql.tmpl` の手順（[04-migrations.md](04-migrations.md)）で作成済みか。同一 DB 内のテーブル単位の GRANT（Read は SELECT のみ。Write は MH-API 本体のテーブルと管理画面専用テーブルへの SELECT / INSERT / UPDATE）にする。雛形 `grants.sql.tmpl` は `db.*` 単位の GRANT のため、テーブル単位に直すか要確認。作成済みかは SealedSecret の中身のため、このリポジトリからは確認できない
- [ ] **本番の実スキーマ**: 調べたのは MH-API の `db/migrations` のみ。本番 MySQL の実スキーマと突き合わせる（Issue #10 はクローズ済みだが、結果は docs に反映されていない）
  - [ ] 列名の誤字 `weapon.rarerity` / `weapon.shapness`、`part.decription`、`weakness.aprt_id`: API では直した名前（`rarity` / `sharpness` / `description` / `part_id`）で受け渡す設計になっている（[openapi.yaml](api/openapi.yaml)）。画面の表示名との対応を [02-spec.md](02-spec.md) §3.1 に反映する
  - [ ] migration にない列・テーブルが本番にないか確認する

### ヘルス（Issue #16。未実装）

- [ ] **Pod / Deployment の状態を取る ServiceAccount と RBAC**: クラスタ内の読み取り専用 ServiceAccount で取得できる（オーナー確認）。`mh-api` namespace の Pod / Deployment の get / list だけを許す Role / RoleBinding を infra に定義する。結果を [02-spec.md](02-spec.md) §5 に反映する
- [ ] **定期取得の仕組み**: Vercel Cron の代わりに、アプリ内のスケジューラか、CronJob のどちらにするか（5 分間隔を想定）。履歴の保存先（管理画面専用テーブル。MH-API 本体と同じ DB）と保持期間

### Vertex AI（Issue #15。未実装）

- [ ] **`gemini-4-hydrogen`**: Vertex AI の Model Garden / 公式ドキュメントで、次を確認する。モデルの仕様は、サードパーティの記事に基づく情報のため（[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)）
  - [ ] モデル ID が `gemini-4-hydrogen` であること
  - [ ] 利用可能なリージョン
  - [ ] 動画・画像入力と structured output（JSON スキーマ指定）への対応
  - [ ] 入力トークン上限（動画の長さの目安に使う）
- [ ] **Vertex AI の認証方式**: 自宅 k3s のクラスタ内から Google Cloud の Vertex AI を呼ぶ認証（サービスアカウントキー、Workload Identity Federation など）。資格情報の SealedSecret への置き方
- [ ] **R2 → Vertex AI へ素材を渡す経路**: 署名付き URL の取得とアップロード、またはファイル API（[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)）

### R2（素材のアップロード。API は実装済み）

- [ ] **R2 バケットの CORS**: ブラウザから署名付き URL へ直接 PUT / GET するため、`mh-api-admin-media` に `https://admin.mh-api.com` からの PUT / GET を許す CORS が要る（Cloudflare の設定。コードからは確認できない）
- [ ] **バケットが非公開であること**、署名なしの URL で取得できないこと（[ADR-0005](adr/0005-store-source-media-in-r2.md) の Confirmation）
- [ ] 署名付き URL の有効期限（既定: アップロード 10 分、閲覧 5 分）とディレクトリ名（キーの構成）が運用に合うか

### 公開経路・認証

- [ ] **`admin.mh-api.com` がインターネットへ出る経路**: infra の `manifests/cloudflared` にはこのホスト名がなく、nginx Ingress のルールだけがある（`manifests/mh-api-admin/ingress.yaml`）。Cloudflare Tunnel のホスト名設定の有無、Cloudflare Access などの前段の有無を確認する（アプリの認証だけで非公開を保つ方針は変わらない。[ADR-0001](adr/0001-nextjs-16-5-on-vercel-private.md)、[ADR-0008](adr/0008-run-on-k3s-instead-of-vercel.md)）
- [ ] **Google の OAuth クライアントのリダイレクト URI** に `https://admin.mh-api.com/api/auth/callback/google` が登録されているか
- [ ] **許可リストでの `sub` の紐づけ手順**（[ADR-0002](adr/0002-google-login-allowlist.md)）: 本番は `ALLOWED_EMAILS` だけが設定されている。`sub` で照合する運用にするか

### CI・配布

- [ ] **`GH_PAT`**（o-ga09/infra の `main` へ push できる PAT）が GitHub の Secret に設定されているか。未設定だと image tag の更新がスキップされる（`image.yml`）
- [ ] **GitHub Pages の有効化**（Issue #5）: 未有効だと `pages.yml` の `configure-pages` が失敗する
- [ ] **CI（lint / build / test）**（Issue #7）: `image.yml` は Docker build のみで、`go test` や `npm run lint` を流す workflow は無い

## 解決済み

| 項目 | 結果 |
|---|---|
| Vercel から MySQL へ、Cloudflare Tunnel 経由で直接つなげるか | つなげない（Issue #9）。Vercel をやめ、クラスタ内から直接つなぐ。Tunnel + Access のサービストークンは使わない（[ADR-0008](adr/0008-run-on-k3s-instead-of-vercel.md)） |
| Vercel が `route.go` をサポートしているか（実行時間・DB 接続管理・Vercel Cron の条件を含む） | Vercel では動かさないため確認不要（Issue #8）。`route.go` は `next start` / standalone で動作する（[ADR-0006](adr/0006-db-access-via-go-gorm-functions.md)） |
| Dockerfile と k8s マニフェスト | 実装済み（Issue #17。`Dockerfile`、`image.yml`、infra の `manifests/mh-api-admin/`） |
| MH-API が実際に接続している DB の実体 | 本番の `DB_NAME` は `mh-api-db`、ホストは `mysql.mysql.svc.cluster.local:3306`（infra のマニフェスト） |
| マイグレーションの実行方法 | このリポジトリでは持たない。MH-API の PR で管理（[ADR-0009](adr/0009-migrations-managed-in-mh-api-repo.md)）。GRANT の手順は [04-migrations.md](04-migrations.md) |
| 管理画面専用のテーブル定義（ステージング・監査・素材） | `internal/model/admin.go` に実装済み |
| 管理画面専用テーブルの置き場（別スキーマか同一 DB か） | MH-API 本体と同じ DB（`mh-api-db`）。本番の設定が正（[ADR-0010](adr/0010-admin-tables-in-mh-api-database.md)） |

## スコープ外（確認不要）

- 本番 MySQL のバックアップ・復元手段（オーナー確定。不要）
