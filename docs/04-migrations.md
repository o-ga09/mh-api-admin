# マイグレーション

方針は [ADR-0007](adr/0007-migration-policy.md)。ここは運用手順。

> **2026-12-04 変更（オーナー指示）**: 本番のテーブルは**すべて MH-API リポジトリの PR で管理する**。このリポジトリには、マイグレーション用のコンテナ・GitHub Actions・infra の Job（ArgoCD PreSync）を作らない。下の `migrations/*.sql` と `cmd/migrate` は、ローカル・テスト用と、MH-API へ移す定義の置き場。

| 対象 | 正の置き場 | 適用 |
|---|---|---|
| MH-API 本体のスキーマ | MH-API リポジトリの `db/migrations` | MH-API の PreSync Job（このリポジトリは触らない） |
| 管理画面専用のテーブル（ステージング・監査・メディア・ヘルス履歴） | 本番: MH-API リポジトリの PR。ローカル・テスト: このリポジトリの `migrations/*.sql` | 本番: MH-API の PreSync Job。ローカル・テスト: `cmd/migrate` |
| Read / Write ユーザーと権限 | `migrations/grants.sql.tmpl` | 管理者が手で実行（マイグレーションに入れない） |
| テスト・ローカルの MH-API テーブル | `internal/model` → GORM `AutoMigrate`（`internal/testdb`） | `go test` / `make dev-db`（本番には実行しない） |

MH-API 本体のしくみ（`github.com/o-ga09/MH-API`）: `cmd/migration/main.go`、[sql-migrate](https://github.com/rubenv/sql-migrate)、`-command up|down|new|status|seed`、`DATABASE_URL`、`db/migrations/*.sql`（`-- +migrate Up / Down`）、履歴テーブルは既定の `gorp_migrations`。Dockerfile のマルチステージで `./migrate` を API のイメージに入れ、infra の `manifests/mh-api/migration-job.yaml`（PreSync）が `./migrate -command up` を実行する。このリポジトリはこれに揃えた。

## 管理画面専用スキーマのマイグレーション

- ファイル: `migrations/<YYYYMMDDHHMMSS>_<name>.sql`。`-- +migrate Up` / `-- +migrate Down` を書く。テーブル名は修飾しない（接続先の DB が管理画面専用スキーマ）。MySQL の DDL は暗黙コミットでロールバックできないため、`IF NOT EXISTS` / `IF EXISTS` で再実行できるようにする
- 新規作成: `make migrate-new name=add-foo`
- `DATABASE_URL` は管理画面専用スキーマへの接続: `user:pass@tcp(host:3306)/mh_admin?parseTime=true`。DB 名が管理画面専用スキーマで、`up` のときだけ `CREATE DATABASE IF NOT EXISTS` する（CREATE 権限が要る）。履歴テーブルは MH-API 本体と同じ設定（sql-migrate の既定の `gorp_migrations`）。管理画面専用スキーマは別スキーマなので、履歴はそのスキーマ内に作られ、MH-API 本体の履歴とは物理的に混ざらない。別スキーマ前提（MH-API 本体と同じ DB には置かない）。`CREATE DATABASE` は MH-API の `cmd/migration` にない処理で、初回デプロイでスキーマを手で作らなくて済むようにするため（`main.go` 内の数行。DB 名は識別子として検証する）。`cmd/migrate` は sql-migrate を直接呼ぶ（間にラッパーのパッケージを置かない）
- 実行: `./migrate -command up | down | status | new`（MH-API の `cmd/migration` と同じ範囲。`down` は MH-API と同じく全て戻す。本番では `down` を実行しない。`status` は適用済みを出す）
- SQL は `migrations` パッケージの embed でバイナリに入るため、実行時に SQL ファイルは不要

ローカルでの確認:

```sh
docker compose up -d
export DATABASE_URL='root:root@tcp(127.0.0.1:33306)/mh_admin_local?parseTime=true'
make migrate-up && make migrate-status
```

## GRANT の運用手順（マイグレーションに入れない）

Read / Write ユーザーの作成と権限付与はパスワードを含むため、Git にも Job にも入れない。管理者が一度実行する（再実行しても安全。`ALTER USER` でパスワードを更新できる）。

1. `migrations/grants.sql.tmpl` を手元にコピーし、`__DB__`（MH-API の DB 名）、`__ADMIN_DB__`、`__READ_USER__` / `__READ_PASSWORD__`、`__WRITE_USER__` / `__WRITE_PASSWORD__`、`__HOST__` を置換する（パスワードはコマンドラインやシェル履歴に残さない）
2. **管理画面専用スキーマが先に必要**（GRANT の対象。`./migrate -command up` の後に実行する）
3. DDL・GRANT 権限のあるユーザーで `mysql` に流す。置換後のファイルは使ったら消す
4. Read / Write の資格情報は、Vercel などアプリ側の環境変数（`.env.example` の `DB_READ_*` / `DB_WRITE_*`）にだけ置く

## 未確認事項

- 管理画面専用のテーブルを MH-API 側へ移す PR は未作成（定義は `migrations/*.sql`）
