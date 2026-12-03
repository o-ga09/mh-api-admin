# 管理画面 API（Go + GORM）

MH-API の MySQL を読み書きする管理画面用の API。Next.js は UI に徹し、DB アクセスはここが担う（[ADR-0003](../docs/adr/0003-direct-production-mysql-access.md)、[ADR-0006](../docs/adr/0006-db-access-via-go-gorm-functions.md)）。
エンドポイントの仕様は [docs/api/openapi.yaml](../docs/api/openapi.yaml)。

## 構成

```
cmd/server        単体の HTTP サーバー（クラスタ内に置ける）
internal/config   環境変数からの設定
internal/db       Read / Write の 2 つの GORM 接続
internal/model    データ種別の定義（15 テーブル）・検証・管理画面専用スキーマのモデル
internal/repository  GORM でのテーブル操作（接続は呼び出し側が渡す）
internal/service  検証 + トランザクション + 監査ログ
internal/audit    監査ログの記録
internal/staging  ステージングの承認・却下
internal/httpapi  REST の入口（http.Handler）と認証
internal/app      依存の組み立て。ここが「コア」と「入口」の境界
migrations        管理画面専用スキーマの DDL と、MySQL ユーザーの権限付与の雛形
```

### Vercel とクラスタ内の両対応の境界

Vercel から Cloudflare Tunnel 経由で MySQL に届くかは未確認（[実装前チェックリスト](../docs/03-pre-implementation-checklist.md)）。そこで:

- ドメインロジックは `service` / `staging` / `repository` にあり、HTTP を知らない。
- HTTP の入口は `httpapi.New(...)` が返す標準の `http.Handler` だけ。`internal/app.New(cfg, log)` がそれを組み立てる。
- 今回あるのは `cmd/server`（`a.Handler()` を `http.Server` に渡す）だけ。Vercel の Go 関数で動かすなら、`app.New` を一度だけ作って `Handler().ServeHTTP(w, r)` を呼ぶ薄い関数を足せばよい（未実装。Vercel の Go ランタイムの制約は未確認）。
- DB 接続は遅延して張られる。接続数の上限は `DB_READ_MAX_CONNS` / `DB_WRITE_MAX_CONNS`。サーバーレスで動かす場合はインスタンスごとに掛け算になる点に注意（ADR-0003）。

## 実行

```sh
cp .env.example .env   # 値を入れる（.env は git に入れない）
set -a; . ./.env; set +a
go run ./cmd/server
```

事前に MySQL 側で、管理画面専用スキーマの作成（`migrations/admin_001_init.sql`）と、Read / Write ユーザーの作成（`migrations/grants.sql`）が必要。どちらも `__ADMIN_DB__` などのプレースホルダを置き換えて、DDL 権限のあるユーザーで流す。
API のユーザーには DDL 権限を与えない。

## テスト

```sh
go vet ./... && go build ./... && golangci-lint run ./...
go test ./...                     # MySQL を使うテストは TEST_MYSQL_ADDR がなければスキップ
docker compose up -d              # mysql:8.0.28（localhost:33306）
TEST_MYSQL_ADDR=127.0.0.1:33306 TEST_MYSQL_ROOT_PASSWORD=root go test ./...
```

MySQL を使うテストは、テストごとに使い捨てのスキーマとユーザーを作り、MH-API の migration（`internal/testdb/mhapi/`。MH-API の `db/migrations` のコピー）と `migrations/*.sql` を流して、Read / Write ユーザーで接続する。終了時に削除する。**本番には接続しない**（接続先は `TEST_MYSQL_ADDR` のみ）。
MH-API 側の migration が増えたら `internal/testdb/mhapi/` を更新する。
