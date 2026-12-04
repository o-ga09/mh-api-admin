-- 素材（R2 のオブジェクト）のメタデータと、ステージングとの紐づけ（ADR-0005）。管理画面専用スキーマに置く。
-- sql-migrate 形式。テーブル名は非修飾（接続先の DB が管理画面専用スキーマ）。ALTER TABLE は再実行できないが、履歴（admin_migrations）で 1 回だけ実行される。

-- +migrate Up
CREATE TABLE IF NOT EXISTS `media_asset` (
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

ALTER TABLE `staging_item`
  ADD COLUMN `media_id` bigint unsigned DEFAULT NULL AFTER `job_id`,
  ADD KEY `idx_staging_item_media` (`media_id`);

-- +migrate Down
ALTER TABLE `staging_item`
  DROP KEY `idx_staging_item_media`,
  DROP COLUMN `media_id`;
DROP TABLE IF EXISTS `media_asset`;
