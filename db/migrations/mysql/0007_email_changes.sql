-- Mirrors db/migrations/postgres/0029_email_changes.sql.
CREATE TABLE IF NOT EXISTS `email_changes` (
  `token_hash` VARCHAR(64) NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `new_email` VARCHAR(320) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `expires_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`token_hash`),
  UNIQUE KEY `email_changes_user_key` (`user_id`),
  KEY `email_changes_expires_idx` (`expires_at`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
