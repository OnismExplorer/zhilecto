-- Mirrors db/migrations/postgres/0026_mail_auth.sql.
CREATE TABLE IF NOT EXISTS `password_resets` (
  `token_hash` VARCHAR(64) NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `expires_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`token_hash`),
  KEY `password_resets_user_idx` (`user_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `pending_signups` (
  `id` VARCHAR(64) NOT NULL,
  `token_hash` VARCHAR(64) NOT NULL,
  `email` VARCHAR(320) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `display_name` VARCHAR(50),
  `invite_token` VARCHAR(64),
  `next_path` VARCHAR(500),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `expires_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `pending_signups_token_key` (`token_hash`),
  KEY `pending_signups_email_idx` (`email`),
  KEY `pending_signups_expires_idx` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
