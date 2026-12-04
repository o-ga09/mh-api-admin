-- 素材（R2 のオブジェクト）のメタデータと、ステージングとの紐づけ（ADR-0005）。管理画面専用スキーマに置く。
-- 使い方: sed 's/__ADMIN_DB__/mh_admin/g' admin_002_media.sql | mysql -u <ddl-user> -p
-- admin_001_init.sql の後に 1 回だけ実行する（ALTER TABLE は再実行できない）。
CREATE TABLE IF NOT EXISTS `__ADMIN_DB__`.`media_asset` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `kind` enum('image','video') NOT NULL,
  `object_key` varchar(255) NOT NULL,
  `filename` varchar(255) NOT NULL,
  `content_type` varchar(100) NOT NULL,
  `size_bytes` bigint unsigned NOT NULL,
  `created_by_email` varchar(255) NOT NULL,
  `created_at` datetime(3) NOT NULL,
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_media_asset_object_key` (`object_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `__ADMIN_DB__`.`staging_item`
  ADD COLUMN `media_id` bigint unsigned DEFAULT NULL AFTER `job_id`,
  ADD KEY `idx_staging_item_media` (`media_id`);
