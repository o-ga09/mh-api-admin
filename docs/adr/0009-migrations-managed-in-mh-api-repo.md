---
status: "accepted"
date: 2026-12-05
decision-makers: o-ga09
---

# 本番のテーブルはすべて MH-API リポジトリの PR で管理し、このリポジトリはマイグレーションを持たない

## Context and Problem Statement

[ADR-0007](0007-migration-policy.md) は、MH-API 本体のスキーマは MH-API が正とし、管理画面専用スキーマはこのリポジトリの `migrations/*.sql`（sql-migrate、`cmd/migrate`）で管理して ArgoCD PreSync の Job で実行すると決めた。その後、オーナーの指示で、マイグレーション用のコンテナ・GitHub Actions・`migrations/`・`cmd/migrate` を削除した（PR #23）。infra の Job のドラフト（infra PR #25）はクローズ済みである。決定が変わったため、新しい ADR で記録する。

## Decision Drivers

* 本番のテーブルの定義と適用の場所を 1 つ（MH-API リポジトリ）にしたい
* 本番の DB に DDL を実行する経路を、このリポジトリに持たせたくない（[ADR-0003](0003-direct-production-mysql-access.md)）
* マイグレーション用のコンテナ・Job の維持の手間を減らしたい

## Considered Options

* 管理画面専用スキーマも sql-migrate で管理し、ArgoCD PreSync で実行する（ADR-0007）
* 本番のテーブルはすべて MH-API リポジトリの PR で管理する
* 管理画面専用スキーマを、アプリの起動時に `AutoMigrate` で作る

## Decision Outcome

Chosen option: "本番のテーブルはすべて MH-API リポジトリの PR で管理する", because 定義の置き場が 1 つになり、このリポジトリに本番への DDL の経路が残らず、コンテナ・Job が不要になるから（オーナー指示 2026-12-04）。

### コードに反映済みの事実

- 削除済み: `cmd/migrate`、`migrations/`、マイグレーション用のコンテナ・GitHub Actions（PR #23）。`gorp_migrations`（sql-migrate の履歴テーブル）はこのリポジトリのどこからも作られない
- 残っている: `internal/model/admin.go` の GORM モデル（`AuditLog` / `StagingItem` / `MediaAsset`）。テスト・ローカルの DB を作る `AutoMigrate`（`internal/testdb`。接続先が `mh_t_*` / `mh_local*` 以外なら拒否し、本番用の経路から import されないことを `guard_test.go` が検査する）。`make dev-db`
- `internal/testdb/grants.sql.tmpl`（Read / Write ユーザーの GRANT の雛形。管理者が値を置換して実行する）
- 本番アプリの環境変数は `DB_NAME=mh-api-db`、`ADMIN_DB_NAME=mh-api-db`（infra のマニフェスト）。管理画面専用テーブルの名前は `admin + ".audit_log"` などで組み立てられ、`ADMIN_DB_NAME` に従う

### ドキュメント上の決定

- 管理画面専用テーブル（ステージング・監査・メディア。ヘルス履歴は未定）の本番への追加は、MH-API リポジトリの PR で行う。定義の元は `internal/model/admin.go` の gorm タグ。`AutoMigrate` は外部キーを作らない近似で、本番とは完全には一致しない
- MH-API の PreSync Job が適用する、という前提は使わない。MH-API 側でどう適用するかは MH-API リポジトリの運用に従う（このリポジトリからは確認できない）
- GRANT は ADR-0007 のとおりマイグレーションに入れない。[04-migrations.md](../04-migrations.md) の手順で管理者が実行する
- ADR-0007 の次の部分は置き換わる: 管理画面専用スキーマの sql-migrate での管理、`gorp_migrations` の履歴、ArgoCD PreSync の Job、`migrations/*.sql` を使うテスト。次は維持する: MH-API 本体のスキーマの正は MH-API の `db/migrations`、テスト・ローカルは GORM の `AutoMigrate`（`internal/testdb` に閉じる）、本番へ `AutoMigrate` を実行しない、GRANT は手順書で管理

### 要確認（コードから確認できない）

- **管理画面専用テーブルを MH-API 側へ追加する PR は未作成**（[04-migrations.md](../04-migrations.md)）。本番にテーブルが無いと、ステージング・監査・素材の API は動かない
- **管理画面専用スキーマを別にする方針と、本番の設定が食い違っている**: ADR-0004・旧 ADR-0007 は「MH-API 本体とは別のスキーマ」としたが、本番の `ADMIN_DB_NAME` は `DB_NAME` と同じ `mh-api-db`。`mh-api-db` に `audit_log` / `staging_item` / `media_asset` が作られることになる。意図した変更か、別スキーマ（例: `mh_admin`）にするかを決める（決定したら本 ADR を更新する）。MH-API 本体に同名のテーブルがないかも確認する
- 上の場合の GRANT（Read / Write ユーザーの権限対象）

### Consequences

* Good, because 本番のテーブルの定義・適用の場所が MH-API に集まる
* Good, because このリポジトリに本番への DDL の経路がない
* Bad, because 管理画面専用テーブルの定義が、このリポジトリのモデルと MH-API の SQL に分かれる（二重管理。モデルの更新漏れが起きうる）
* Bad, because 管理画面の機能追加がテーブルを要するとき、MH-API 側の PR とリリースが先に要る
* Bad, because GRANT は自動化されず、権限の変更は管理者の手作業になる

### Confirmation

- `cmd/migrate`・`migrations/`・マイグレーション用 workflow がリポジトリに無い
- `internal/testdb/guard_test.go` が通る（本番用の経路が `testdb` を import しない）

## Pros and Cons of the Options

### 管理画面専用スキーマも sql-migrate + ArgoCD PreSync（ADR-0007）

* Good, because デプロイと同時に自動適用され、履歴が残る
* Bad, because コンテナ・Job・Actions の維持が要り、infra とこのリポジトリに跨る

### 本番のテーブルはすべて MH-API の PR で管理する

* Good, because 置き場が 1 つ
* Bad, because 定義が二重になる。MH-API 側の作業に依存する

### 起動時の `AutoMigrate`

* Good, because 手順が不要
* Bad, because 本番へ `AutoMigrate` を実行する経路ができ、アプリに DDL 権限が要る。採用しない

## More Information

- 置き換える ADR: [ADR-0007](0007-migration-policy.md)
- [04-migrations.md](../04-migrations.md)、PR #21（ADR-0007 の実装）・PR #23（削除）
- [ADR-0008](0008-run-on-k3s-instead-of-vercel.md)
