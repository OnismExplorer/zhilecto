-- Mirrors db/migrations/postgres/0031_announcements_audit_retention.sql (the 30..3650 day range is
-- checked by the application; MySQL 5.7 does not enforce CHECK).
ALTER TABLE `announcements` ADD COLUMN `dismissible` TINYINT(1) NOT NULL DEFAULT 1;
ALTER TABLE `system_settings`
  ADD COLUMN `audit_keep_create` INT,
  ADD COLUMN `audit_keep_update` INT,
  ADD COLUMN `audit_keep_delete` INT;
UPDATE `system_settings` SET `audit_keep_create` = 365, `audit_keep_update` = 365, `audit_keep_delete` = 730 WHERE `id` = 1;
CREATE INDEX `admin_audit_log_action_idx` ON `admin_audit_log` (`action`, `created_at`);
