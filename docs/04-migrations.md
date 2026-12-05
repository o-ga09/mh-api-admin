# マイグレーション

方針は [ADR-0009](adr/0009-migrations-managed-in-mh-api-repo.md)（[ADR-0007](adr/0007-migration-policy.md) を置き換えた）。

> **本番のテーブルは、すべて MH-API リポジトリの PR で管理する**（オーナー指示 2026-12-04）。このリポジトリには、マイグレーションの SQL・実行コマンド・コンテナ・GitHub Actions・infra の Job を持たない（PR #23 で削除。`cmd/migrate`・`migrations/`・sql-migrate の履歴テーブル `gorp_migrations` も無い。infra PR #25 のドラフトはクローズ済み）。テスト・ローカル開発のテーブルは GORM の `AutoMigrate` で作る。

| 対象 | 正の置き場 | 適用 |
|---|---|---|
| MH-API 本体のテーブル | MH-API リポジトリの `db/migrations` | MH-API 側の運用（このリポジトリからは確認できない） |
| 管理画面専用のテーブル（ステージング・監査・メディア。ヘルス履歴は未定。MH-API 本体と同じ DB に置く。[ADR-0010](adr/0010-admin-tables-in-mh-api-database.md)） | MH-API リポジトリの PR（本番）。`internal/model/admin.go` の GORM モデル（テスト・ローカル） | 本番: MH-API 側の運用。テスト・ローカル: `AutoMigrate`（`internal/testdb`。本番には実行しない） |
| Read / Write ユーザーと権限 | `internal/testdb/grants.sql.tmpl`（雛形） | 本番: 管理者が手で実行 |

## テーブルの定義

管理画面専用テーブルの GORM モデルは `internal/model/admin.go`（`AuditLog` / `StagingItem` / `MediaAsset`）。型・長さ・インデックスは gorm タグに書いてあり、MH-API の PR で追加するテーブルの定義の元にする。`AutoMigrate` は外部キーを作らない近似で、制約の詳細は [internal/testdb/README.md](../internal/testdb/README.md)。

## 抽出ジョブのテーブル（MH-API の PR で追加するもの。Issue #15）

抽出ジョブ（[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)）のために、管理画面専用テーブル `extraction_job` が 1 つ要る。このリポジトリでは作らない（マイグレーションを持たない。ADR-0009）。定義の元は `internal/model/admin.go` の `ExtractionJob`（テスト・ローカルは `AutoMigrate` で作る）。MH-API の PR には次の DDL 案を使う。既存の `staging_item`（`corrected` を持つ）と `media_asset` は、列の追加なしで足りる（`staging_item.job_id` は varchar(64) で、ジョブ id の 10 進文字列を入れる）。

```sql
CREATE TABLE extraction_job (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  media_id        BIGINT UNSIGNED NOT NULL,                -- media_asset.id（外部キーは張らない。AutoMigrate と揃える）
  resource        VARCHAR(64)  NOT NULL,                   -- 抽出するデータ種別（monster, weapon, ...）
  note            VARCHAR(500) NULL,                       -- 抽出のヒント
  status          ENUM('uploaded','extracting','extracted','failed') NOT NULL DEFAULT 'uploaded',
  model           VARCHAR(100) NOT NULL,                   -- 例: gemini-4-hydrogen
  attempts        INT NOT NULL DEFAULT 0,                  -- 実行を開始した回数
  failure_reason  VARCHAR(1000) NULL,
  candidates      INT NOT NULL DEFAULT 0,                  -- 登録した候補（staging_item）の数
  input_tokens    BIGINT NULL,
  output_tokens   BIGINT NULL,
  progress_sec    DOUBLE NULL,                             -- ストリーミング抽出: 動画内で最後に読み取った位置（秒）。MH-API PR #353 で追加
  partial_result  JSON NULL,                               -- 同: 確定済みの項目・候補。抽出中だけ書き、完了後は staging_item が正
  progress_at     DATETIME(3) NULL,                        -- 同: 上の 2 つを最後に更新した時刻（SSE の差分検知）
  heartbeat_at    DATETIME(3) NULL,                        -- 抽出中の生存の記録。途絶えたジョブは待機に戻す
  started_at      DATETIME(3) NULL,
  finished_at     DATETIME(3) NULL,
  created_by_email VARCHAR(255) NOT NULL,
  created_at      DATETIME(3) NOT NULL,
  updated_at      DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_extraction_job_media (media_id),
  KEY idx_extraction_job_status (status, created_at),
  KEY idx_extraction_job_started (started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

- GRANT: Write ユーザーに `extraction_job` への SELECT / INSERT / UPDATE、Read ユーザーに SELECT（既存の管理画面専用テーブルと同じ。DELETE は不要）
- 名前の衝突: `extraction_job` も、MH-API 本体のテーブルと重ならないか要確認（[ADR-0010](adr/0010-admin-tables-in-mh-api-database.md)）
- このテーブルが本番に無いと、抽出ジョブの API（`/api/admin/extraction/jobs`）は 500 になる。それ以外の API には影響しない

## ローカル・テスト

- `docker compose up -d && make dev-db`（`mh_local` と `mh_admin_local` を作る。`AutoMigrate` は接続先の DB 名が `mh_local*` / `mh_t_*` のときだけ実行する）
- `make test`（`TEST_MYSQL_ADDR` と `TEST_MYSQL_ROOT_PASSWORD` を付けて `go test ./internal/...`）

## GRANT の運用手順（本番）

Read / Write ユーザーの作成と権限付与はパスワードを含むため、Git には入れない。管理者が一度実行する（再実行しても安全。`ALTER USER` でパスワードを更新できる）。

1. `internal/testdb/grants.sql.tmpl` を手元にコピーし、`__DB__`（MH-API の DB 名）、`__ADMIN_DB__`（本番は `__DB__` と同じ値）、`__READ_USER__` / `__READ_PASSWORD__`、`__WRITE_USER__` / `__WRITE_PASSWORD__`、`__HOST__` を置換する（パスワードはコマンドラインやシェル履歴に残さない）
   - 権限は同一 DB 内のテーブル単位が方針（Read は SELECT のみ。Write は MH-API 本体のテーブルと管理画面専用テーブルへの SELECT / INSERT / UPDATE。ADR-0010）。雛形は `db.*` 単位の GRANT なので、テーブル単位に直すかは要確認
2. **管理画面専用のテーブルが先に必要**（GRANT の対象。MH-API の PR によるテーブルの追加の後に実行する）
3. DDL・GRANT 権限のあるユーザーで `mysql` に流す。置換後のファイルは使ったら消す
4. Read / Write の資格情報は、infra の SealedSecret `mh-api-admin-secret`（`DB_READ_USER` / `DB_READ_PASSWORD` / `DB_WRITE_USER` / `DB_WRITE_PASSWORD`）にだけ置く

## 未確認事項（要確認）

- 管理画面専用のテーブルを MH-API 側へ追加する PR は未作成
- 管理画面専用テーブルは MH-API 本体と同じ DB（`mh-api-db`）に置く（解決済み。本番の `ADMIN_DB_NAME` = `DB_NAME`。ADR-0010）。名前（`audit_log` / `staging_item` / `media_asset`）が MH-API 本体のテーブルと衝突しないか、プレフィックスを付けるかは要確認
- MH-API 側でのテーブルの適用方法（PreSync Job など）
