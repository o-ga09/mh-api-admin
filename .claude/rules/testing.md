# テストルール

## Go

- テストファイルは実装と同一パッケージ・同一ディレクトリ（`foo.go` → `foo_test.go`）。ブラックボックスが必要なときだけ `package xxx_test`
- テーブル駆動（`[]struct{ name, input, want }`）+ `t.Run` を基本形とする。サブテスト名は日本語可
- **テスト関数名（`func TestXxx`）に日本語を含めない。** `Test<対象>_<条件・期待>` の英語（ASCII）にし、日本語はサブテスト名かコメントに書く
- ctx は **`t.Context()`**。テスト内で `context.Background()` / `TODO()` を作らない
- DB は**実 MySQL**を使う（`docker compose up -d && make dev-db`。接続先は `TEST_MYSQL_ADDR`）。`internal/testdb` が分離した DB を用意する。**DB のモック禁止。** `TEST_MYSQL_ADDR` が無いと DB テストはスキップされる
- R2 などの外部サービスは、インターフェースを介した差し替えにする。テストで外部ネットワークにアクセスしない
- HTTP は `net/http/httptest` + 実際のルーター（`httpapi.Server.Handler`）で検証する（`internal/httpapi/*_test.go` 参照）
- `time.Sleep` をテスト内で使わない
- 実行: `make test`（`go test ./internal/...`）、静的解析: `make lint`

## フロントエンド（TypeScript）

- テストランナーは Node 標準の `node --test`（`npm test`）。対象は `lib/**/*.test.ts` と `mocks/**/*.test.ts`。テストは実装の隣に置く（`foo.ts` → `foo.test.ts`）
- API クライアント・署名・エラー変換・MSW ハンドラなど、**ロジックは純粋関数に出して `lib/` でテストする**。fetch は差し替えて外部へ出さない
- 型検査は `npm run typecheck`、lint は `npm run lint`
- 画面の見た目・配線の確認は `node scripts/screenshots.mjs` / `node scripts/e2e-api.mjs`（README 参照）

## カバレッジ

- `go test ./internal/... -coverprofile=coverage.out` で計測できる。`service` / `model` のビジネスロジックは 80% 以上を目標とする
