---
status: "superseded by ADR-0009"
date: 2026-12-04
decision-makers: o-ga09
---

# マイグレーション方針: MH-API 本体のスキーマはあちらが正、管理画面専用スキーマはここで管理し ArgoCD PreSync で実行する

## Context and Problem Statement

このリポジトリには、MH-API 本体の `db/migrations` のコピー（`internal/testdb/mhapi/*.sql`、テスト用）と、管理画面専用スキーマの DDL（`migrations/admin_001_init.sql`（のち `admin_002_media.sql`）。手で `sed` して `mysql` に流す形）が混在していた。コピーは MH-API 側が変わるたびに食い違う二重管理で、管理画面専用スキーマの適用は手作業で、デプロイと結びついていない。どこが何の正で、誰がどう適用するかを決める。

## Decision Drivers

* MH-API 本体のスキーマの正を 1 か所（MH-API の `db/migrations`）にしたい
* 管理画面専用スキーマは、MH-API 本体のデプロイ（ArgoCD の PreSync の Job）と同じ仕組みで、デプロイ時に自動で適用したい
* 本番の MH-API の DB に、管理画面のコードが DDL を実行できない構造にしたい（[ADR-0003](0003-direct-production-mysql-access.md)）
* パスワードを Git に入れない

## Considered Options

* MH-API 本体のコピーを残す（現状）
* MH-API 本体のコピーを消し、テストでは GORM の `AutoMigrate` でテーブルを作る。管理画面専用スキーマは MH-API と同じツール（sql-migrate）で管理し、ArgoCD PreSync の Job で実行する
* 管理画面専用スキーマも `AutoMigrate` で本番に作る

## Decision Outcome

Chosen option: "MH-API 本体のコピーを消し、テストでは `AutoMigrate`。管理画面専用スキーマは sql-migrate で管理し ArgoCD PreSync で実行する", because 二重管理がなくなり、管理画面専用スキーマの適用が MH-API 本体と同じ仕組み・同じ運用になり、本番へ `AutoMigrate` を実行する経路がそもそも存在しないから。

- **MH-API 本体のスキーマ**はあちらの `db/migrations`（sql-migrate、`-- +migrate Up / Down`）が唯一の正。このリポジトリには置かない。実スキーマの確認はあちらで行う
- **テスト・ローカル開発用の DB**は、このリポジトリのモデル（`internal/model` の `Resource` 定義。列名は実スキーマの誤字 `rarerity` / `shapness` / `decription` / `aprt_id` に合わせてある）から作る GORM の構造体に対して `AutoMigrate` で作る。`AutoMigrate` を呼ぶコードは `internal/testdb` に閉じる。本番用の起動経路（`route.go` / `internal/app`）が `testdb` を import しないこと、他のパッケージが `AutoMigrate` / `Migrator` を呼ばないことを `internal/testdb/guard_test.go` が検査する。実行時にも、接続先の DB 名が `mh_t_*`（テスト）・`mh_local*`（ローカル）でなければ拒否する。**本番の MH-API の DB には `AutoMigrate` を実行しない**
- `AutoMigrate` は MH-API の実スキーマと完全には一致しない（外部キー制約、複合主キー、一部のインデックス、一部の列の NULL 可否）。テスト用の近似であり、制約は `internal/testdb/README.md` と [04-migrations.md](../04-migrations.md) に書く
- **管理画面専用スキーマ**（ステージング・監査・メディア・ヘルス履歴など）は、このリポジトリの `migrations/*.sql`（sql-migrate 形式）で管理する。ツールは MH-API と同じ [sql-migrate](https://github.com/rubenv/sql-migrate)。`cmd/migrate`（`-command up|down|status|new`）が SQL を embed したバイナリで、MH-API と同じ `./migrate -command up` の使い方。履歴テーブルは MH-API 本体と同じ設定（sql-migrate の既定の `gorp_migrations`）。管理画面専用スキーマは別スキーマなので、履歴はそのスキーマ内に作られ、MH-API 本体の履歴とは混ざらない（別スキーマ前提。MH-API 本体と同じ DB には置かない）
- **2026-12-04 変更（オーナー指示）**: 本番のテーブルは**すべて MH-API リポジトリの PR で管理する**。このリポジトリでは、マイグレーションの SQL（`migrations/`）・実行コマンド（`cmd/migrate`）・コンテナ・GitHub Actions・infra の Job（infra PR #25）を持たず、削除した。テスト・ローカルの管理画面専用テーブルも `internal/model` の GORM モデルへの `AutoMigrate` で作る（`AutoMigrateAdmin`）。下の「管理画面専用スキーマは sql-migrate で管理」「実行」に関する記述は、この変更で置き換わった
- **実行**は ArgoCD の PreSync フックの Job（infra リポジトリ。マニフェストの実体は infra の `manifests/mh-api-admin/` だけで、このリポジトリには置かない。container 名 `migration`、`./migrate -command up`、`DATABASE_URL` は SealedSecret）。接続ユーザーはスキーマの作成・変更ができるユーザーで、実行時の Read / Write ユーザーとは別
- **GRANT（Read / Write ユーザーの権限付与）はマイグレーションに入れない**。パスワードを含み、Git に入れられないため。`internal/testdb/grants.sql.tmpl` を、管理者が値を置換して実行する冪等な手順として残す（`CREATE USER IF NOT EXISTS` + `ALTER USER`。再実行でパスワードを更新できる）。手順は [04-migrations.md](../04-migrations.md)

### Consequences

* Good, because MH-API 本体のスキーマの二重管理がなくなる
* Good, because 管理画面専用スキーマが、デプロイ時に自動で適用され、履歴が残る
* Good, because 本番の MH-API の DB を `AutoMigrate` で触る経路が、コードとテストで塞がれている
* Bad, because テストの DB は本番と完全には一致しない（FK・一部のインデックス・NULL 可否）。MH-API 側のスキーマ変更への追従は、モデル（`internal/model`）の更新で行う
* Bad, because GRANT は自動化されず、権限の変更は管理者の手作業になる
* Bad, because アプリ側のイメージのビルド・push と、infra へのマニフェストの追加が前提になる（infra への追加はオーナーのレビュー・マージで本番に反映される）
- 2026-12-05: この ADR は [ADR-0009](0009-migrations-managed-in-mh-api-repo.md) に置き換えられた（`superseded by ADR-0009`）。管理画面専用スキーマの sql-migrate・ArgoCD PreSync の Job は実装後に削除された（PR #23）。本文の「2026-12-04 変更」の行が、置き換えの経緯
- 2026-12-05: 管理画面専用スキーマを別にする前提も [ADR-0010](0010-admin-tables-in-mh-api-database.md) で取り消された（本番は MH-API 本体と同じ DB）
