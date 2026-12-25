-- Mirrors db/migrations/postgres/0051_resume.sql (lengths and values are kept by the application).
CREATE TABLE IF NOT EXISTS `resumes` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `content` MEDIUMTEXT NOT NULL,
  `projects` JSON NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `resumes_uq_0` (`owner_id`, `id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `resume_talks` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `resume_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `job_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `title` VARCHAR(120) NOT NULL,
  `material` TEXT NOT NULL,
  `depth` INT NOT NULL,
  `turns` JSON NOT NULL,
  `report` JSON,
  `status` VARCHAR(20) NOT NULL DEFAULT 'active',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `ended_at` DATETIME(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `resume_talks_uq_0` (`owner_id`, `id`),
  KEY `resume_talks_owner_idx` (`owner_id`, `created_at`),
  KEY `resume_talks_resume_idx` (`resume_id`),
  KEY `resume_talks_job_idx` (`job_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`resume_id`) REFERENCES `resumes` (`id`) ON DELETE SET NULL,
  FOREIGN KEY (`job_id`) REFERENCES `job_applications` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

DELIMITER $$
CREATE TRIGGER `zl_resumes_ins` BEFORE INSERT ON `resumes` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF @zl_return_table = 'resumes' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$
CREATE TRIGGER `zl_resumes_upd` BEFORE UPDATE ON `resumes` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF @zl_return_table = 'resumes' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$
CREATE TRIGGER `zl_resumes_del` BEFORE DELETE ON `resumes` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$
CREATE TRIGGER `zl_resume_talks_ins` BEFORE INSERT ON `resume_talks` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF @zl_return_table = 'resume_talks' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$
CREATE TRIGGER `zl_resume_talks_upd` BEFORE UPDATE ON `resume_talks` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF @zl_return_table = 'resume_talks' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$
CREATE TRIGGER `zl_resume_talks_del` BEFORE DELETE ON `resume_talks` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$
DELIMITER ;
