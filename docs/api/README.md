# 管理画面 API（Go + GORM）

MH-API の MySQL を読み書きする管理画面用の API。Next.js は UI に徹し、DB アクセスは Go が担う（[ADR-0003](../adr/0003-direct-production-mysql-access.md)、[ADR-0006](../adr/0006-db-access-via-go-gorm-functions.md)）。
エンドポイントの仕様は [openapi.yaml](openapi.yaml)。HTML 版は https://o-ga09.github.io/mh-api-admin/ で公開する（`main` へのマージ後。[.github/workflows/pages.yml](../../.github/workflows/pages.yml) が Redocly で生成して GitHub Pages にデプロイする。生成物はコミットしない）。

## API ドキュメント（HTML）

```sh
# 検証（警告・エラーなし）
npx @redocly/cli@2.87.0 lint docs/api/openapi.yaml --config docs/api/redocly.yaml
# 単一の HTML を生成（_site/ は .gitignore 済み）
npx @redocly/cli@2.87.0 build-docs docs/api/openapi.yaml --config docs/api/redocly.yaml -o _site/index.html
```

GitHub Pages の有効化は、リポジトリの Settings → Pages → Source を「GitHub Actions」にする（初回のみ）。

Go は Next.js 16.5 の実験機能 **Go Route Handlers（`route.go`）** として、`app/api/admin/[...path]/route.go` の 1 つのキャッチオールに置いている（Vercel は route.go ごとに Function を数え、Hobby プランの上限 12 を超えるため）。振り分けは Echo v5 のルーター。URL は `/api/admin/...`。

## 構成

```
go.mod              リポジトリルートの 1 つの Go モジュール（route.go から internal/ を import できる位置）。go 1.26（Echo v5 の要件）
app/api/admin/[...path]/route.go   Next.js の入口（package route）。全メソッドを Server.Handler()（Echo v5 のルーター）に渡すだけ
internal/app        依存の組み立て。Admin() が route.go 用の共有 Server を遅延初期化（環境変数から）
internal/httpapi    ハンドラの実体（Echo の c.Bind / c.Validate で入力を束縛・検証し、サービスを呼んで JSON を返す）。Routes() が全エンドポイントの表
internal/handler    net/http と Echo v5 のアダプタ（Handle、Validator、HTTPErrorHandler）
internal/middleware echo.MiddlewareFunc の共通スタック（リクエスト ID・復旧・ログ・本文サイズ制限・HMAC 署名認証 + 許可リスト）
internal/config     環境変数からの設定
internal/db         Read / Write の 2 つの GORM 接続
internal/model      データ種別の定義（15 テーブル）・検証・管理画面専用スキーマのモデル
internal/repository GORM でのテーブル操作（接続は呼び出し側が渡す）
internal/service    検証 + トランザクション + 監査ログ（Echo に依存しない）
internal/audit      監査ログの記録
internal/staging    ステージングの登録・承認・却下
internal/media      素材の R2 署名付き URL（aws-sdk-go-v2 の S3 presign）とメタデータ
migrations          管理画面専用スキーマのマイグレーション（sql-migrate 形式。cmd/migrate が embed して実行）と、権限付与の雛形（grants.sql.tmpl）
cmd/migrate         マイグレーションの実行（-command up|down|status|new。sql-migrate を直接呼ぶ。履歴（gorp_migrations）は管理画面専用スキーマ内。ArgoCD PreSync の Job）
internal/testdb     テスト・ローカル用の MySQL（MH-API のテーブルは GORM の AutoMigrate。本番には実行しない）
```

### ルーティングと Echo v5

- URL のルーティングは Echo v5 のルーター（`Server.Handler`。エンドポイントの表は `Server.Routes()`、動的セグメントは `:type` / `:id`）。Next.js の `route.go` は `[...path]` の 1 つだけ。
- Echo v5 は HTTP の境界だけ: `c.Bind`（パスパラメータ・クエリ・JSON 本文）、`c.Validate`（go-playground/validator）、`HTTPErrorHandler`（統一エラー JSON）、`echo.MiddlewareFunc`。
- `handler.Adapter.Handle(fn, params...)` が、`e.NewContext(r, w)` で `*echo.Context` を作り、`r.PathValue(name)` から `c.SetPathValues` へパスパラメータを渡し、ミドルウェアを手動で合成して（ルーターを通らないので `e.Use` は効かない）呼ぶ。
- Echo v5 の癖: 埋め込む構造体は公開（大文字始まり）の型にする（小文字始まりだと束縛が値を設定できない）。`c.Bind` は `Content-Type: application/json` のない本文を 415 にする。

### route.go

- ハンドラの実体は `internal/httpapi.Server` の 1 か所だけ。入口は `route.go` だけで、`Server.Handler` が Echo のルーターと共通ミドルウェアを適用する（単体の Go サーバーは持たない。Vercel で動かない場合は Next.js アプリごと自宅クラスタに置く。[ADR-0006](../adr/0006-db-access-via-go-gorm-functions.md)）。
- `route.go` の配置・メソッド・動的セグメント名は `Server.Routes()` の表と一致しなければならない。`internal/httpapi/routes_test.go` が検査する（`route.go` は Next.js のラッパー越しにしか動かせず、`go vet ./app/...` は括弧を含むディレクトリ名のため使えない）。
- `next build` は全 `route.go` を 1 つの Go 実行ファイルにまとめる。`internal/app.Admin()` は、そのプロセスで 1 回だけ初期化される。設定が不正なら全リクエストが 500（詳細はログのみ）。
- Go のコードは `internal/` に置く。`internal/` の可視性ルールにより、モジュールルート（リポジトリルート）配下の `app/**/route.go` から import できる。
- `go mod tidy` は `app/**` の `[type]` ディレクトリで失敗する。実行するときは `app/api` を一時的に退避する。

## 実行

事前に MySQL 側で、管理画面専用スキーマの作成（`./migrate -command up`。`DATABASE_URL` は DDL 権限のあるユーザーで、管理画面専用スキーマを指す）と、Read / Write ユーザーの作成（`migrations/grants.sql.tmpl` の値を置換して管理者が実行）が必要。API のユーザーには DDL 権限を与えない。本番では ArgoCD の PreSync の Job が `./migrate -command up` を実行する。手順は [04-migrations.md](../04-migrations.md)。


Go 1.26 以上が PATH に必要（`next dev` / `next build` で使う。`next start` は不要）。Turbopack（既定）が必須。

```sh
npm ci
# DB・認証の環境変数を渡して起動する（.env.example 参照）
npm run dev        # または npm run build && npm run start
```

## 開発コマンド

ルートには `node_modules/` があり、`app/` のディレクトリ名に `[id]` が含まれるため、`./...` は使わず、パッケージを明示する。

```sh
go vet ./cmd/... ./internal/... ./migrations/...
go build ./cmd/... ./internal/... ./migrations/...
golangci-lint run ./cmd/... ./internal/... ./migrations/...
go test ./cmd/... ./internal/... ./migrations/...   # MySQL を使うテストは TEST_MYSQL_ADDR がなければスキップ
docker compose up -d                                # mysql:8.0.28（localhost:33306）
TEST_MYSQL_ADDR=127.0.0.1:33306 TEST_MYSQL_ROOT_PASSWORD=root go test ./cmd/... ./internal/... ./migrations/...
npm run lint && npm run build                       # route.go のビルドも含む
```

MySQL を使うテストは、テストごとに使い捨てのスキーマとユーザーを作る。MH-API のテーブルは `internal/model` から作る GORM モデルへの `AutoMigrate`（MH-API の migration のコピーは持たない。制約は [internal/testdb/README.md](../../internal/testdb/README.md)）、管理画面専用スキーマは `migrations/*.sql` を cmd/migrate と同じ sql-migrate で流し、Read / Write ユーザーで接続する。終了時に削除する。**本番には接続しない**（接続先は `TEST_MYSQL_ADDR` のみ）。`AutoMigrate` は本番に実行せず、`internal/testdb` に閉じている（`guard_test.go`）。
