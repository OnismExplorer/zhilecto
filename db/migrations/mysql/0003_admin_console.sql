-- Mirrors db/migrations/postgres/0025_admin_console.sql.
ALTER TABLE `users` ADD COLUMN `must_change_password` TINYINT(1) NOT NULL DEFAULT 0, ADD COLUMN `invite_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin;

CREATE TABLE IF NOT EXISTS `admin_audit_log` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `actor_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `actor_label` VARCHAR(320) NOT NULL,
  `action` VARCHAR(40) NOT NULL,
  `target_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `target_label` VARCHAR(320) NOT NULL DEFAULT '',
  `detail` JSON,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `admin_audit_log_created_idx` (`created_at`),
  KEY `admin_audit_log_target_idx` (`target_id`, `created_at`),
  FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `invites` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `token_hash` VARCHAR(64) NOT NULL,
  `note` VARCHAR(100) NOT NULL DEFAULT '',
  `max_uses` INT NOT NULL,
  `uses` INT NOT NULL DEFAULT 0,
  `expires_at` DATETIME(3) NOT NULL,
  `revoked_at` DATETIME(3),
  `created_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `invites_token_hash_key` (`token_hash`),
  FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `announcements` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `title` VARCHAR(60) NOT NULL,
  `body` VARCHAR(500) NOT NULL DEFAULT '',
  `tone` VARCHAR(16) NOT NULL DEFAULT 'info',
  `starts_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `ends_at` DATETIME(3),
  `created_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `announcements_window_idx` (`starts_at`, `ends_at`),
  FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `announcement_dismissals` (
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `announcement_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `dismissed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`owner_id`, `announcement_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`announcement_id`) REFERENCES `announcements` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `notifications` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `kind` VARCHAR(40) NOT NULL,
  `title` VARCHAR(120) NOT NULL,
  `body` VARCHAR(500) NOT NULL DEFAULT '',
  `href` VARCHAR(300),
  `read_at` DATETIME(3),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `notifications_owner_idx` (`owner_id`, `created_at`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `achievements` (
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `code` VARCHAR(40) NOT NULL,
  `unlocked_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`owner_id`, `code`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `login_events` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `method` VARCHAR(16) NOT NULL,
  `success` TINYINT(1) NOT NULL,
  `ip` VARCHAR(64),
  `user_agent` VARCHAR(300),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `login_events_user_idx` (`user_id`, `created_at`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `user_avatars` (
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `mime` VARCHAR(16) NOT NULL,
  `data` LONGBLOB NOT NULL,
  `byte_size` INT NOT NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`user_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

DELIMITER $$

CREATE TRIGGER `zl_admin_audit_log_ins` BEFORE INSERT ON `admin_audit_log` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NOT (CHAR_LENGTH(NEW.`action`) BETWEEN 1 AND 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'admin_audit_log' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_admin_audit_log_upd` BEFORE UPDATE ON `admin_audit_log` FOR EACH ROW
BEGIN
  IF NOT (CHAR_LENGTH(NEW.`action`) BETWEEN 1 AND 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'admin_audit_log' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_invites_ins` BEFORE INSERT ON `invites` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NOT (NEW.`max_uses` BETWEEN 1 AND 1000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`uses` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'invites' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_invites_upd` BEFORE UPDATE ON `invites` FOR EACH ROW
BEGIN
  IF NOT (NEW.`max_uses` BETWEEN 1 AND 1000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`uses` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'invites' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_announcements_ins` BEFORE INSERT ON `announcements` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NOT (CHAR_LENGTH(NEW.`title`) BETWEEN 1 AND 60) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`tone` IN ('info', 'success', 'warning')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'announcements' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_announcements_upd` BEFORE UPDATE ON `announcements` FOR EACH ROW
BEGIN
  IF NOT (CHAR_LENGTH(NEW.`title`) BETWEEN 1 AND 60) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`tone` IN ('info', 'success', 'warning')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'announcements' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_announcement_dismissals_ins` BEFORE INSERT ON `announcement_dismissals` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF @zl_return_table = 'announcement_dismissals' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`owner_id`, NEW.`announcement_id`)); END IF;
END$$

CREATE TRIGGER `zl_announcement_dismissals_upd` BEFORE UPDATE ON `announcement_dismissals` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF @zl_return_table = 'announcement_dismissals' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`owner_id`, NEW.`announcement_id`)); END IF;
END$$

CREATE TRIGGER `zl_announcement_dismissals_del` BEFORE DELETE ON `announcement_dismissals` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_notifications_ins` BEFORE INSERT ON `notifications` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`kind`) BETWEEN 1 AND 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`title`) BETWEEN 1 AND 120) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'notifications' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_notifications_upd` BEFORE UPDATE ON `notifications` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`kind`) BETWEEN 1 AND 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`title`) BETWEEN 1 AND 120) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'notifications' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_notifications_del` BEFORE DELETE ON `notifications` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_achievements_ins` BEFORE INSERT ON `achievements` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`code`) BETWEEN 1 AND 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'achievements' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`owner_id`, NEW.`code`)); END IF;
END$$

CREATE TRIGGER `zl_achievements_upd` BEFORE UPDATE ON `achievements` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`code`) BETWEEN 1 AND 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'achievements' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`owner_id`, NEW.`code`)); END IF;
END$$

CREATE TRIGGER `zl_achievements_del` BEFORE DELETE ON `achievements` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_login_events_ins` BEFORE INSERT ON `login_events` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NOT (NEW.`method` IN ('password', 'github', 'wechat', 'register', 'invite', 'miniprogram')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'login_events' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_login_events_upd` BEFORE UPDATE ON `login_events` FOR EACH ROW
BEGIN
  IF NOT (NEW.`method` IN ('password', 'github', 'wechat', 'register', 'invite', 'miniprogram')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'login_events' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_user_avatars_ins` BEFORE INSERT ON `user_avatars` FOR EACH ROW
BEGIN
  IF NOT (NEW.`mime` IN ('image/webp', 'image/jpeg', 'image/png')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`byte_size` BETWEEN 1 AND 524288) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'user_avatars' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`user_id`)); END IF;
END$$

CREATE TRIGGER `zl_user_avatars_upd` BEFORE UPDATE ON `user_avatars` FOR EACH ROW
BEGIN
  IF NOT (NEW.`mime` IN ('image/webp', 'image/jpeg', 'image/png')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`byte_size` BETWEEN 1 AND 524288) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'user_avatars' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`user_id`)); END IF;
END$$

DELIMITER ;
