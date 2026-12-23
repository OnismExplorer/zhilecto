-- Mirrors db/migrations/postgres/0044_operations.sql (ranges are checked by the application;
-- MySQL has no row level security to open).
CREATE TABLE IF NOT EXISTS `system_jobs` (
  `name` VARCHAR(40) NOT NULL,
  `started_at` DATETIME(3) NOT NULL,
  `duration_ms` INT NOT NULL DEFAULT 0,
  `ok` BOOLEAN NOT NULL,
  `ok_at` DATETIME(3),
  `error` VARCHAR(1000),
  `detail` JSON,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

ALTER TABLE `system_settings`
  ADD COLUMN `backup_alert_hours` INT NOT NULL DEFAULT 48,
  ADD COLUMN `backup_alert_at` DATETIME(3),
  ADD COLUMN `ai_hourly_limit` INT NOT NULL DEFAULT 30,
  ADD COLUMN `ai_daily_limit` INT,
  ADD COLUMN `maintenance` BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN `maintenance_message` VARCHAR(300) NOT NULL DEFAULT '',
  ADD COLUMN `maintenance_at` DATETIME(3);

CREATE TABLE IF NOT EXISTS `ai_user_limits` (
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `hourly_limit` INT,
  `daily_limit` INT,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`user_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

ALTER TABLE `ai_usage`
  ADD COLUMN `feature` VARCHAR(40) NOT NULL DEFAULT '',
  ADD COLUMN `model` VARCHAR(200),
  ADD COLUMN `shared` BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN `input_tokens` INT,
  ADD COLUMN `output_tokens` INT,
  ADD COLUMN `succeeded` BOOLEAN,
  ADD COLUMN `ref_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  ADD KEY `ai_usage_created_idx` (`created_at`);

DELIMITER $$
CREATE TRIGGER `zl_system_jobs_ins` BEFORE INSERT ON `system_jobs` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$
CREATE TRIGGER `zl_system_jobs_upd` BEFORE UPDATE ON `system_jobs` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$
CREATE TRIGGER `zl_system_jobs_del` BEFORE DELETE ON `system_jobs` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$
CREATE TRIGGER `zl_ai_user_limits_ins` BEFORE INSERT ON `ai_user_limits` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$
CREATE TRIGGER `zl_ai_user_limits_upd` BEFORE UPDATE ON `ai_user_limits` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$
CREATE TRIGGER `zl_ai_user_limits_del` BEFORE DELETE ON `ai_user_limits` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.user_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$
DELIMITER ;
