-- 管理画面専用スキーマ（ステージング・監査）。MH-API 本体のスキーマ（db/migrations の対象）には置かない。
-- スキーマ名は ADMIN_DB_NAME に合わせる。実行は DDL 権限のあるユーザー（API の Read / Write ユーザーではない）。
-- 使い方: sed 's/__ADMIN_DB__/mh_admin/g' admin_001_init.sql | mysql -u <ddl-user> -p
CREATE DATABASE IF NOT EXISTS `__ADMIN_DB__` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `__ADMIN_DB__`.`audit_log` (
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

CREATE TABLE IF NOT EXISTS `__ADMIN_DB__`.`staging_item` (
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
