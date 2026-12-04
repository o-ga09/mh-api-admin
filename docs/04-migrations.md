# マイグレーション

方針は [ADR-0007](adr/0007-migration-policy.md)。

> **2026-12-04 変更（オーナー指示）**: 本番のテーブルは**すべて MH-API リポジトリの PR で管理する**。このリポジトリには、マイグレーションの SQL・実行コマンド（`cmd/migrate`）・コンテナ・GitHub Actions・infra の Job を持たない。テスト・ローカル開発のテーブルは GORM の `AutoMigrate` で作る。

| 対象 | 正の置き場 | 適用 |
|---|---|---|
| MH-API 本体のテーブル | MH-API リポジトリの `db/migrations` | MH-API の PreSync Job |
| 管理画面専用のテーブル（ステージング・監査・メディア・ヘルス履歴） | MH-API リポジトリの PR（本番）。`internal/model` の GORM モデル（テスト・ローカル） | 本番: MH-API の Job。テスト・ローカル: `AutoMigrate`（`internal/testdb`。本番には実行しない） |
| Read / Write ユーザーと権限 | `internal/testdb/grants.sql.tmpl`（ローカル・テスト用の雛形） | 本番: 管理者が手で実行 |

## テーブルの定義

管理画面専用テーブルの GORM モデルは `internal/model/admin.go`（`AuditLog` / `StagingItem` / `MediaAsset`）。型・長さ・インデックスは gorm タグに書いてあり、MH-API の PR で追加するテーブルの定義の元にする。`AutoMigrate` は外部キーを作らない近似で、制約の詳細は [internal/testdb/README.md](../internal/testdb/README.md)。

## GRANT の運用手順（本番）

Read / Write ユーザーの作成と権限付与はパスワードを含むため、Git には入れない。管理者が一度実行する（再実行しても安全。`ALTER USER` でパスワードを更新できる）。

1. `internal/testdb/grants.sql.tmpl` を手元にコピーし、`__DB__`（MH-API の DB 名）、`__ADMIN_DB__`、`__READ_USER__` / `__READ_PASSWORD__`、`__WRITE_USER__` / `__WRITE_PASSWORD__`、`__HOST__` を置換する（パスワードはコマンドラインやシェル履歴に残さない）
2. **管理画面専用のテーブルが先に必要**（GRANT の対象。MH-API のマイグレーションの後に実行する）
3. DDL・GRANT 権限のあるユーザーで `mysql` に流す。置換後のファイルは使ったら消す
4. Read / Write の資格情報は、Vercel などアプリ側の環境変数（`.env.example` の `DB_READ_*` / `DB_WRITE_*`）にだけ置く

## 未確認事項

- 管理画面専用のテーブルを MH-API 側へ移す PR は未作成
