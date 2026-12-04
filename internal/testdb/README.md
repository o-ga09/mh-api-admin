# internal/testdb

テスト（`go test`）とローカル開発用の、使い捨て / ローカル専用の MySQL スキーマを作る。**本番には接続しない・実行しない**。

- MH-API 本体のテーブルは、MH-API の migration のコピーではなく、`internal/model` の定義から作った GORM モデルへの `AutoMigrate`（`automigrate.go`）で作る。MH-API の `db/migrations` が唯一の正（[ADR-0007](../../docs/adr/0007-migration-policy.md)）。
- 管理画面専用スキーマのテーブル（`audit_log` / `staging_item` / `media_asset`）も、`internal/model/admin.go` の GORM モデルへの `AutoMigrate`（`AutoMigrateAdmin`）で作る。外部キーは作らない。本番のテーブルは MH-API リポジトリの PR で管理する。
- `AutoMigrate` を呼ぶのはこのパッケージだけ。`guard_test.go` が、本番用のコードから `testdb` を import していないこと、他で `AutoMigrate` / `Migrator` を呼んでいないことを検査する。実行時も、DB 名が `mh_t_*` / `mh_local*` でなければ拒否する。

## AutoMigrate の制約（本番の実スキーマとの差）

列名（誤字 `rarerity` / `shapness` / `decription` / `aprt_id` を含む）と、列の型・長さは実スキーマに揃えてある（`automigrate_test.go` が列名を検査）。次は再現しない。

- 外部キー制約（`monster_id` → `monster.monster_id` など）。参照先の存在は管理画面のサービス層が確認する
- 複合主キー（`monster` は `(id, monster_id)`）。ここでは `id` のみ
- MH-API の migration が付けた一部のインデックス・`AUTO_INCREMENT` の初期値
- NULL 可否: 管理画面で必須の列を NOT NULL にしている。実スキーマでは NULL 可の `monster.name` / `ranking.ranking` / `ranking.vote_year` も NOT NULL になる

スキーマそのものの正しさの確認には、MH-API 側の migration を使う。

## 使い方

- `go test`: `TEST_MYSQL_ADDR=127.0.0.1:33306 TEST_MYSQL_ROOT_PASSWORD=root go test ./internal/...`（未設定ならスキップ）
- ローカル開発用 DB: `docker compose up -d && make dev-db`（`mh_local` と `mh_admin_local`、Read / Write ユーザーを作る。接続先が loopback でなければ拒否）
