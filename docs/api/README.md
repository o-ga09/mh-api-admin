# 管理画面 API（Go + GORM）

MH-API の MySQL を読み書きする管理画面用の API。Next.js は UI に徹し、DB アクセスは Go が担う（[ADR-0003](../adr/0003-direct-production-mysql-access.md)、[ADR-0006](../adr/0006-db-access-via-go-gorm-functions.md)）。
エンドポイントの仕様は [openapi.yaml](openapi.yaml)。HTML 版は https://o-ga09.github.io/mh-api-admin/ で公開する（`main` へのマージ後。[.github/workflows/pages.yml](../../.github/workflows/pages.yml) が Redocly で生成して GitHub Pages にデプロイする。生成物はコミットしない）。

## API ドキュメント（HTML）

```sh
# 検証（警告・エラーなし）
pnpm --package=@redocly/cli@2.87.0 dlx redocly lint docs/api/openapi.yaml --config docs/api/redocly.yaml
# 単一の HTML を生成（_site/ は .gitignore 済み）
pnpm --package=@redocly/cli@2.87.0 dlx redocly build-docs docs/api/openapi.yaml --config docs/api/redocly.yaml -o _site/index.html
```

GitHub Pages の有効化は、リポジトリの Settings → Pages → Source を「GitHub Actions」にする（初回のみ）。

Go は Next.js 16.5 の実験機能 **Go Route Handlers（`route.go`）** として、`app/api/admin/**/route.go` に **エンドポイントごと**（1 パス = 1 ディレクトリ）に置いている。URL は `/api/admin/...`。ルーティングは Next.js のファイルルーティングで、catch-all（`[...path]`）は使わない（一時期 Vercel の Hobby プランの Function 数の上限（12）のためキャッチオールにしていたが、k3s で動かす現在はこの制約がない。[ADR-0008](../adr/0008-run-on-k3s-instead-of-vercel.md)、Issue #29）。本番は自宅 k3s クラスタ上のコンテナで、ブラウザは `/api/proxy/**` を呼び、中継が同じ Pod 内の `/api/admin/**` へ署名付きで渡す。

## 構成

```
go.mod              リポジトリルートの 1 つの Go モジュール（route.go から internal/ を import できる位置）。go 1.26（Echo v5 の要件）
app/api/admin/**/route.go   Next.js の入口（package route。エンドポイントごと。動的セグメントは [type] / [id]）。Server.Handle で共通ミドルウェアを適用するだけ
app/api/proxy/**/route.ts   ブラウザ向けの中継（admin と同じ構成。lib/api/proxy-route.ts が署名付きで /api/admin/** へ中継）
internal/app        依存の組み立て。Admin() が route.go 用の共有 Server を遅延初期化（環境変数から）
internal/httpapi    ハンドラの実体（Echo の c.Bind / c.Validate で入力を束縛・検証し、サービスを呼んで JSON を返す）。Routes() が全エンドポイントの表
internal/handler    net/http と Echo v5 のアダプタ（Handle、Validator、HTTPErrorHandler）
internal/middleware echo.MiddlewareFunc の共通スタック（リクエスト ID・復旧・ログ・本文サイズ制限・HMAC 署名認証 + 許可リスト）
internal/config     環境変数からの設定
internal/db         Read / Write の 2 つの GORM 接続
internal/model      データ種別の定義（15 テーブル）・検証・管理画面専用テーブル（ステージング・監査・素材・抽出ジョブ）のモデル
internal/repository GORM でのテーブル操作（接続は呼び出し側が渡す）
internal/service    検証 + トランザクション + 監査ログ（Echo に依存しない）
internal/audit      監査ログの記録
internal/staging    ステージングの登録・修正後データの保存・承認・却下、CSV の取り込み（ImportCSV）とジョブ単位の一括承認（ApproveJob）
internal/csvimport  CSV を項目定義に沿った行へ変換（形式の誤りは行番号つきで拒否）
internal/extract    抽出ジョブ（ジョブの作成・再試行、サーバー内のワーカー、素材の取得（R2）、Vertex AI（`Extractor`。フェイクあり）、出力スキーマの導出と結果の検証）
internal/media      素材の R2 署名付き URL（aws-sdk-go-v2 の S3 presign）とメタデータ
internal/testdb     テスト・ローカル用の MySQL（MH-API のテーブルは GORM の AutoMigrate。本番には実行しない）
```

### ルーティングと Echo v5

- URL のルーティングは Next.js のファイルルーティング（`route.go` の置き場所。動的セグメントは `[type]` / `[id]`）。Echo のルーターは使わない。エンドポイントの表は `Server.Routes()`（`Server.Handler` はこの表を標準の `ServeMux` に載せた、`route.go` を介さずに全エンドポイントを通すテスト用）。
- Echo v5 は HTTP の境界だけ: `c.Bind`（パスパラメータ・クエリ・JSON 本文）、`c.Validate`（go-playground/validator）、`HTTPErrorHandler`（統一エラー JSON）、`echo.MiddlewareFunc`。
- `handler.Adapter.Handle(fn, params...)` が、`e.NewContext(r, w)` で `*echo.Context` を作り、`r.PathValue(name)` から `c.SetPathValues` へパスパラメータを渡し、ミドルウェアを手動で合成して（ルーターを通らないので `e.Use` は効かない）呼ぶ。
- Echo v5 の癖: 埋め込む構造体は公開（大文字始まり）の型にする（小文字始まりだと束縛が値を設定できない）。`c.Bind` は `Content-Type: application/json` のない本文を 415 にする。

### route.go

- ハンドラの実体は `internal/httpapi.Server` の 1 か所だけ。入口は `route.go`（エンドポイントごと）で、それぞれが `Server.Handle(handler, "type", "id")` で共通ミドルウェアを適用する（単体の Go サーバーは持たない。Next.js アプリごと自宅 k3s クラスタに置いて動かしている。[ADR-0006](../adr/0006-db-access-via-go-gorm-functions.md)、[ADR-0008](../adr/0008-run-on-k3s-instead-of-vercel.md)）。
- `route.go` の配置・メソッド・動的セグメント名は `Server.Routes()` の表と一致しなければならない。`internal/httpapi/routes_test.go` が検査する。OpenAPI のパス・メソッドとの対応は `lib/api/routes.test.ts`（`pnpm test`）が `route.go` / 中継の `route.ts` の両方について検査する（`route.go` は Next.js のラッパー越しにしか動かせず、`go vet ./app/...` は括弧を含むディレクトリ名のため使えない）。
- `next build` は全 `route.go` を 1 つの Go 実行ファイルにまとめる（ビルドには Go が要り、実行（`next start` / standalone）には要らない。Dockerfile の builder に Go 1.26 を入れている）。`internal/app.Admin()` は、そのプロセスで 1 回だけ初期化される。設定が不正なら全リクエストが 500（詳細はログのみ）。
- Go のコードは `internal/` に置く。`internal/` の可視性ルールにより、モジュールルート（リポジトリルート）配下の `app/**/route.go` から import できる。
- `go mod tidy` は `app/**` の `[type]` ディレクトリで失敗する。実行するときは `app/api` を一時的に退避する。

## 実行

事前に MySQL 側で、管理画面専用のテーブルの作成（本番は MH-API リポジトリの PR で追加する。**未作成**。ローカルは `make dev-db`）と、Read / Write ユーザーの作成（`internal/testdb/grants.sql.tmpl` の値を置換して管理者が実行）が必要。API のユーザーには DDL 権限を与えない。本番のテーブルは MH-API 側のマイグレーションで作る。GRANT の手順は [04-migrations.md](../04-migrations.md)。


Go 1.26 以上が PATH に必要（`next dev` / `next build` で使う。`next start` は不要）。Turbopack（既定）が必須。本番のイメージは `docker build --platform linux/amd64 .`（[Dockerfile](../../Dockerfile)）。

```sh
pnpm install --frozen-lockfile
# DB・認証の環境変数を渡して起動する（.env.example 参照）
pnpm run dev        # または pnpm run build && pnpm run start
```

## 開発コマンド

ルートには `node_modules/` があり、`app/` のディレクトリ名に `[id]` が含まれるため、`./...` は使わず、パッケージを明示する。

```sh
go vet ./internal/...
go build ./internal/...
golangci-lint run ./internal/...
go test ./internal/...   # MySQL を使うテストは TEST_MYSQL_ADDR がなければスキップ
docker compose up -d                                # mysql:8.0.28（localhost:33306）
TEST_MYSQL_ADDR=127.0.0.1:33306 TEST_MYSQL_ROOT_PASSWORD=root go test ./internal/...
pnpm run lint && pnpm run build                       # route.go のビルドも含む
```

MySQL を使うテストは、テストごとに使い捨てのスキーマとユーザーを作る。MH-API のテーブルは `internal/model` から作る GORM モデルへの `AutoMigrate`（MH-API の migration のコピーは持たない。制約は [internal/testdb/README.md](../../internal/testdb/README.md)）、管理画面専用テーブルも `internal/model/admin.go` の GORM モデルへの `AutoMigrate` で作り（`migrations/` と `cmd/migrate` は削除済み。[ADR-0009](../adr/0009-migrations-managed-in-mh-api-repo.md)）、Read / Write ユーザーで接続する。終了時に削除する。**本番には接続しない**（接続先は `TEST_MYSQL_ADDR` のみ）。`AutoMigrate` は本番に実行せず、`internal/testdb` に閉じている（`guard_test.go`）。
