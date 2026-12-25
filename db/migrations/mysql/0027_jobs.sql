-- Mirrors db/migrations/postgres/0050_jobs.sql (lengths and values are kept by the application).
CREATE TABLE IF NOT EXISTS `job_applications` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `company` VARCHAR(80) NOT NULL,
  `role` VARCHAR(80) NOT NULL DEFAULT '',
  `stage` VARCHAR(20) NOT NULL DEFAULT 'applied',
  `applied_on` VARCHAR(10),
  `link` VARCHAR(1000) NOT NULL DEFAULT '',
  `place` VARCHAR(60) NOT NULL DEFAULT '',
  `salary` VARCHAR(60) NOT NULL DEFAULT '',
  `jd` TEXT NOT NULL,
  `notes` TEXT NOT NULL,
  `plan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `version` INT NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `job_applications_uq_0` (`owner_id`, `id`),
  KEY `job_applications_plan_idx` (`plan_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`plan_id`) REFERENCES `study_plans` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `job_rounds` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `job_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `name` VARCHAR(40) NOT NULL,
  `starts_at` DATETIME(3),
  `minutes` INT NOT NULL DEFAULT 60,
  `mode` VARCHAR(20) NOT NULL DEFAULT 'online',
  `place` VARCHAR(500) NOT NULL DEFAULT '',
  `note` TEXT NOT NULL,
  `outcome` VARCHAR(20) NOT NULL DEFAULT 'pending',
  `reminded` INT NOT NULL DEFAULT 0,
  `reviewed_at` DATETIME(3),
  `review_note` VARCHAR(1000) NOT NULL DEFAULT '',
  `question_ids` JSON NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `job_rounds_job_idx` (`owner_id`, `job_id`),
  KEY `job_rounds_time_idx` (`owner_id`, `starts_at`),
  FOREIGN KEY (`owner_id`, `job_id`) REFERENCES `job_applications` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

DELIMITER $$
CREATE TRIGGER `zl_job_applications_ins` BEFORE INSERT ON `job_applications` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF @zl_return_table = 'job_applications' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$
CREATE TRIGGER `zl_job_applications_upd` BEFORE UPDATE ON `job_applications` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF @zl_return_table = 'job_applications' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$
CREATE TRIGGER `zl_job_applications_del` BEFORE DELETE ON `job_applications` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$
CREATE TRIGGER `zl_job_rounds_ins` BEFORE INSERT ON `job_rounds` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF @zl_return_table = 'job_rounds' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$
CREATE TRIGGER `zl_job_rounds_upd` BEFORE UPDATE ON `job_rounds` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF @zl_return_table = 'job_rounds' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$
CREATE TRIGGER `zl_job_rounds_del` BEFORE DELETE ON `job_rounds` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$
DELIMITER ;
