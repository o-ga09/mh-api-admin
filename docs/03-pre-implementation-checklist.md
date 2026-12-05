# 実装前チェックリスト

実装を始める前に、事実として確認する項目。決定が要る論点ではなく、調べて確かめる作業なので、[99-open-questions.md](99-open-questions.md) とは分けている。確認できたらチェックを入れ、結果を該当する ADR・仕様に反映する。

> 2026-12-05: 管理画面を Vercel ではなく自宅 k3s クラスタ上のコンテナで動かすことにした（[ADR-0008](adr/0008-run-on-k3s-instead-of-vercel.md)）。Vercel と Cloudflare Tunnel に関する項目は解決済みとして「解決済み」に移した。マイグレーションは MH-API リポジトリの PR で管理する（[ADR-0009](adr/0009-migrations-managed-in-mh-api-repo.md)）。

## 確認項目（未確認）

コードや infra のマニフェストから確認できないもの。

### DB・マイグレーション

- [ ] **管理画面専用テーブルを MH-API リポジトリへ追加する PR**: `audit_log` / `staging_item` / `media_asset` / `extraction_job`（定義の元は `internal/model/admin.go`。`extraction_job` の DDL 案は [04-migrations.md](04-migrations.md)）。本番にテーブルが無いと、ステージング・監査・素材の API は動かない。ヘルス履歴のテーブルは、保存先と保持期間を決めてから（[04-migrations.md](04-migrations.md)）
- [ ] **管理画面専用テーブル名が MH-API 本体のテーブルと衝突しないか**: 管理画面専用テーブルは MH-API 本体と同じ DB（`mh-api-db`）に置く（解決済み。[ADR-0010](adr/0010-admin-tables-in-mh-api-database.md)）。名前は `audit_log` / `staging_item` / `media_asset` でプレフィックスなどの命名規則がない。本番に同名のテーブルがないこと、MH-API 本体が将来同名を使わないことを確認し、必要ならプレフィックスを付けるか決める（決め打ちしない）
- [ ] **Read / Write ユーザーの作成と GRANT**: `internal/testdb/grants.sql.tmpl` の手順（[04-migrations.md](04-migrations.md)）で作成済みか。同一 DB 内のテーブル単位の GRANT（Read は SELECT のみ。Write は MH-API 本体のテーブルと管理画面専用テーブルへの SELECT / INSERT / UPDATE）にする。雛形 `grants.sql.tmpl` は `db.*` 単位の GRANT のため、テーブル単位に直すか要確認。作成済みかは SealedSecret の中身のため、このリポジトリからは確認できない
- [ ] **本番の実スキーマ**: 調べたのは MH-API の `db/migrations` のみ。本番 MySQL の実スキーマと突き合わせる（Issue #10 はクローズ済みだが、結果は docs に反映されていない）
  - [ ] 列名の誤字 `weapon.rarerity` / `weapon.shapness`、`part.decription`、`weakness.aprt_id`: API では直した名前（`rarity` / `sharpness` / `description` / `part_id`）で受け渡す設計になっている（[openapi.yaml](api/openapi.yaml)）。画面の表示名との対応を [02-spec.md](02-spec.md) §3.1 に反映する
  - [ ] migration にない列・テーブルが本番にないか確認する

### ヘルス（Issue #16）

- [x] **Pod / Deployment の状態の取得方法**: k3s 上の ServiceAccount による Kubernetes API に決定（Prometheus は使わない）。`mh-api` namespace の Pod / Deployment の get / list だけを許す RBAC を infra に定義した（o-ga09/infra#29。マージ後に `kubectl auth can-i` で確認する）
- [x] **定期取得の仕組み**: 定期実行は作らず、画面表示のたびのオンデマンド取得 + 30 秒キャッシュにした。履歴は保存しない（必要になれば別 Issue）

### Vertex AI（Issue #15。バックエンドは実装済み。実機は未確認）
公式ドキュメント（[Gemini 4 Hydrogen](https://cloud.google.com/vertex-ai/generative-ai/docs/models/gemini/4-hydrogen)、最終更新 2026-12-04）と Go SDK（`google.golang.org/genai` v1.80.0）のソースで確認した事実と、実機で未確認の事項に分ける。詳細は [ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md) の「実装（2026-12-05）」。

**公式で確認済み**
- [x] モデル ID が `gemini-4-hydrogen` であること（GA、2026-11-12）
- [x] 利用可能なリージョン: `global`、マルチリージョン `us`・`eu`（既定は `global`）
- [x] 動画・画像入力と structured output（JSON スキーマ指定）への対応（SDK の `ResponseJsonSchema` で指定できる）
- [x] 入力トークン上限: コンテキスト 1,048,576 トークン。動画は音声つきで約 45 分、音声なしで約 1 時間
- [x] 入力サイズの上限: inline 1 部品 256 MB、Cloud Storage 1 ファイル 2 GiB、**公開 HTTP(S) URL 1 ファイル 15 MiB**。画像は PNG・JPEG・WebP・HEIC・HEIF（GIF は不可）
- [x] **R2 → Vertex AI へ素材を渡す経路**: サーバーが R2 から GetObject で取得して inline で渡す（署名付き URL は 15 MiB 上限で動画に向かない。Cloud Storage 経由は新しい GCP リソースが要る）。上限は `EXTRACT_MAX_INPUT_BYTES`（既定 50 MiB。メモリは素材の約 4 倍。[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md) 参照）
- [x] **Vertex AI の認証方式（コード側）**: アプリケーションのデフォルト認証情報。`GOOGLE_APPLICATION_CREDENTIALS` にサービスアカウントキー（JSON）のファイルを指す。ロールは Vertex AI User（`roles/aiplatform.user`）

**実機で未確認（実クレデンシャルが無いため）**
- [ ] 実際の Vertex AI への呼び出し（認証の通り方、クォータ、structured output の出力の質、動画の長さの上限、思考レベルの既定、料金）
- [ ] サービスアカウント・キーの作成と、SealedSecret への置き方（オーナーが `kubeseal` で作る。キー名と手順は infra の PR に書いた）
- [ ] GCP の月額予算アラートの設定（Issue #15。コードでは設定できない）
- [ ] 実際の R2 からの取得（`R2Fetcher`。httptest の S3 互換サーバーでのみ確認）
- [ ] 本番の DB に `extraction_job` テーブルがあること（MH-API の PR。DDL 案は [04-migrations.md](04-migrations.md)）
- [ ] 再起動後、Next.js が Go のプロセスを起動する前（最初の Go ルートへのリクエストの前）はワーカーが動かない点が運用上問題ないか（待機中のジョブは、画面を開けば拾われる）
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
