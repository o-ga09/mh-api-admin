---
status: "accepted"
date: 2026-12-05
decision-makers: o-ga09
---

# 管理画面専用テーブルは MH-API 本体と同じ DB に置く（別スキーマ案を取り消す）

## Context and Problem Statement

[ADR-0004](0004-vertex-ai-extraction-with-staging.md) と [ADR-0007](0007-migration-policy.md)（および [ADR-0003](0003-direct-production-mysql-access.md) の一部）は、ステージング・監査・メディアなどの管理画面専用テーブルを、MH-API 本体のスキーマとは別の「管理画面専用スキーマ」に置くとしていた。一方、本番の設定（infra の `manifests/mh-api-admin/deployment.yaml`）は `DB_NAME=mh-api-db`、`ADMIN_DB_NAME=mh-api-db` で、同じ DB を指している。docs と本番のどちらが正かを決める。

## Decision Drivers

* ステージングの承認で本番テーブルへ反映するとき、同一トランザクションで書きたい
* テーブルの定義・マイグレーションの置き場を MH-API 本体の PR に一本化したい（[ADR-0009](0009-migrations-managed-in-mh-api-repo.md)）
* 管理画面専用の DB（スキーマ）を別に作る運用・GRANT の手間を増やしたくない

## Considered Options

* 管理画面専用テーブルを MH-API 本体と同じ DB（`mh-api-db`）に置く
* 管理画面専用の別スキーマ（例: `mh_admin`）に置く（当初案）

## Decision Outcome

Chosen option: "管理画面専用テーブルを MH-API 本体と同じ DB に置く", because 本番の設定がすでにそうなっており（オーナー決定 2026-12-05。本番の設定が正）、承認時のステージングから本番テーブルへの反映を 1 つのトランザクションにでき、定義とマイグレーションを MH-API 本体の PR だけで管理できるから。

### 変更の経緯

1. 当初（ADR-0004、ADR-0007）: MH-API 本体のスキーマ（`db/migrations`）に混ぜないため、同じ MySQL サーバー内の別スキーマに置く案だった
2. ADR-0009（2026-12-05）で、本番のテーブルをすべて MH-API の PR で管理すると決めた。このとき、本番の `ADMIN_DB_NAME` が `DB_NAME` と同じであることを「別スキーマ前提との食い違い」として要確認にした
3. 本 ADR（2026-12-05）: オーナーが、本番の設定が正しい（同一 DB が設計どおり）と決定した。**別スキーマ前提の記述は取り消す**

### 内容

- 管理画面専用テーブル（`staging_item`、`audit_log`、`media_asset` ほか。ヘルス履歴は未定）は、MH-API 本体と同じ DB（`mh-api-db`）に置く。定義・マイグレーションは MH-API 本体のリポジトリの PR で管理する（ADR-0009）
- **Read / Write の分離（ADR-0003）は、同一 DB 内のテーブル単位の GRANT で行う**: Read ユーザーは SELECT のみ。Write ユーザーは、MH-API 本体のテーブルと管理画面専用テーブルへの DML（SELECT / INSERT / UPDATE。削除は `deleted_at` による論理削除のため DELETE は不要）。DDL 権限は誰にも与えない。DB 単位の `GRANT ... ON db.*` では MH-API 本体のテーブルが増えるたびに権限が広がるため、対象テーブルを明示する運用にするかは要確認（下記）
- 承認時（ステージング → 本番テーブル）の反映と、ステージングの状態更新・監査ログの記録は、同じ DB なので同一トランザクションでできる（`internal/staging` が使う Write 接続）
- `ADMIN_DB_NAME` は、コードでは `DB_NAME` と別の値も取れる設定として残っている（既定 `mh_admin`）。本番は `DB_NAME` と同じ値を渡す。テスト・ローカルは別の DB（`mh_local` と `mh_admin_local`）を使う

### 命名規則（管理画面専用テーブル名が MH-API 本体のテーブルと衝突しないために）

- 現状の名前は `audit_log` / `staging_item` / `media_asset`（`internal/model/admin.go` の `TableName`）で、**プレフィックスなどの命名規則はない**。MH-API 本体のテーブル（`monster`、`item`、`weapon` ほか。[02-spec.md](../02-spec.md) §3.1）とは重ならないが、MH-API 本体が将来同名のテーブルを追加する可能性や、本番に既に同名のテーブルがないかは、このリポジトリからは確認できない（**要確認**。[03-pre-implementation-checklist.md](../03-pre-implementation-checklist.md)）。プレフィックス（例: `admin_`）を付けるかは決め打ちしない

### Consequences

* Good, because 承認時の反映（ステージング → 本番テーブル）、状態更新、監査ログを同一トランザクションにできる
* Good, because DB が 1 つで、マイグレーションと GRANT の対象が MH-API の DB に集まる
* Bad, because MH-API 本体のスキーマ（`db/migrations`）と管理画面専用テーブルが同じ DB に混在し、名前の衝突と、MH-API 本体の更新の影響を受けうる
* Bad, because 管理画面の Write ユーザーが MH-API 本体のテーブルと同じ DB に書き込め、権限の設計（テーブル単位の GRANT）を誤ると影響が広がる
* Bad, because ステージングに障害や大量のデータが入ると、本番と同じ DB の性能に影響する

### Confirmation

- 本番の `ADMIN_DB_NAME` と `DB_NAME` が同じ値である（infra のマニフェスト）
- Read ユーザーで書き込みが失敗し、Write ユーザーに DDL 権限がない
- 承認の反映が失敗したとき、ステージングの状態と本番テーブルの両方がロールバックされる

## Pros and Cons of the Options

### 同じ DB に置く

* Good, because 同一トランザクション、管理が 1 か所
* Bad, because 名前の衝突、権限の設計が要る

### 別スキーマに置く（当初案）

* Good, because MH-API 本体のスキーマと混ざらず、権限を DB 単位で分けられる
* Bad, because スキーマをまたぐ反映になり、定義・GRANT・マイグレーションの対象が増える。本番の設定と異なる

## More Information

- 置き換える記述: [ADR-0004](0004-vertex-ai-extraction-with-staging.md)（ステージングの置き場を別スキーマとする部分）、[ADR-0007](0007-migration-policy.md)、[ADR-0003](0003-direct-production-mysql-access.md)（Read / Write の GRANT の対象）
- [ADR-0009](0009-migrations-managed-in-mh-api-repo.md)、[04-migrations.md](../04-migrations.md)
