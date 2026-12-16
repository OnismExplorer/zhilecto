-- Mirrors db/migrations/postgres/0030_error_alerts.sql.
ALTER TABLE `system_settings` ADD COLUMN `error_alert_at` DATETIME(3);
