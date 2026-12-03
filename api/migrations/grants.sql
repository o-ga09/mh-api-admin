-- Read / Write の MySQL ユーザーと権限の雛形（ADR-0003）。DDL 権限のあるユーザーで実行する。
-- プレースホルダは sed などで置き換える: __DB__（MH-API の DB）、__ADMIN_DB__、
-- __READ_USER__ / __READ_PASSWORD__、__WRITE_USER__ / __WRITE_PASSWORD__、__HOST__（例: '%' や '10.42.%'）
--
-- Read:  MH-API の DB と管理画面専用スキーマへの SELECT のみ。
-- Write: 本番テーブルへ SELECT / INSERT / UPDATE（削除は deleted_at による論理削除なので DELETE は不要）。
--        管理画面専用スキーマへ SELECT / INSERT / UPDATE（監査ログ・ステージング）。
-- DDL 権限は誰にも与えない。

CREATE USER IF NOT EXISTS '__READ_USER__'@'__HOST__' IDENTIFIED BY '__READ_PASSWORD__';
CREATE USER IF NOT EXISTS '__WRITE_USER__'@'__HOST__' IDENTIFIED BY '__WRITE_PASSWORD__';

GRANT SELECT ON `__DB__`.* TO '__READ_USER__'@'__HOST__';
GRANT SELECT ON `__ADMIN_DB__`.* TO '__READ_USER__'@'__HOST__';

GRANT SELECT, INSERT, UPDATE ON `__DB__`.* TO '__WRITE_USER__'@'__HOST__';
GRANT SELECT, INSERT, UPDATE ON `__ADMIN_DB__`.* TO '__WRITE_USER__'@'__HOST__';
