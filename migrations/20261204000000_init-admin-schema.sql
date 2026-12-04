-- 管理画面専用スキーマ（ステージング・監査）。MH-API 本体のスキーマ（MH-API の db/migrations の対象）には置かない。
-- 形式・ツールは MH-API と同じ sql-migrate（-- +migrate Up / Down）。接続先の DB（DATABASE_URL の DB 名）が管理画面専用スキーマで、
-- DB 自体は cmd/migrate が CREATE DATABASE IF NOT EXISTS で用意する。履歴テーブルは MH-API 本体と同じ設定（sql-migrate の既定 gorp_migrations）で、接続先の管理画面専用スキーマ内に作られる。
-- 実行は DDL 権限のあるユーザー（API の Read / Write ユーザーではない）。

-- +migrate Up
CREATE TABLE IF NOT EXISTS `audit_log` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `at` datetime(3) NOT NULL,
  `actor_sub` varchar(255) NOT NULL,
  `actor_email` varchar(255) NOT NULL,
  `table_name` varchar(64) NOT NULL,
  `primary_key` varchar(64) NOT NULL,
  `operation` enum('create','update','delete') NOT NULL,
  `staging_id` bigint unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_audit_log_at` (`at`),
  KEY `idx_audit_log_table` (`table_name`, `primary_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `staging_item` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `job_id` varchar(64) NOT NULL DEFAULT '',
  `resource` varchar(64) NOT NULL,
  `operation` enum('create','update') NOT NULL DEFAULT 'create',
  `target_id` bigint unsigned DEFAULT NULL,
  `extracted` json NOT NULL,
  `corrected` json DEFAULT NULL,
  `validation_errors` json DEFAULT NULL,
  `status` enum('pending','registered','rejected') NOT NULL DEFAULT 'pending',
  `reject_reason` varchar(500) DEFAULT NULL,
  `reviewed_by_sub` varchar(255) DEFAULT NULL,
  `reviewed_by_email` varchar(255) DEFAULT NULL,
  `reviewed_at` datetime(3) DEFAULT NULL,
  `applied_id` bigint unsigned DEFAULT NULL,
  `created_at` datetime(3) NOT NULL,
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_staging_item_status` (`status`, `created_at`),
  KEY `idx_staging_item_job` (`job_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- +migrate Down
DROP TABLE IF EXISTS `staging_item`;
DROP TABLE IF EXISTS `audit_log`;
