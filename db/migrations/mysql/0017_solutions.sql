-- Mirrors db/migrations/postgres/0039_solutions.sql (ids by the application; value ranges by the
-- application and the column types).
CREATE TABLE IF NOT EXISTS `community_settings` (
  `id` INT NOT NULL,
  `enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `link_allow` VARCHAR(2000) NOT NULL DEFAULT '',
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
INSERT INTO `community_settings` (`id`) VALUES (1);

CREATE TABLE IF NOT EXISTS `solution_posts` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `bank_question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `author_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `body_md` TEXT NOT NULL,
  `code` MEDIUMTEXT NOT NULL,
  `language` VARCHAR(20) NOT NULL DEFAULT '',
  `code_key` VARCHAR(64) NOT NULL DEFAULT '',
  `anonymous` TINYINT(1) NOT NULL DEFAULT 1,
  `ai_assisted` TINYINT(1) NOT NULL DEFAULT 0,
  `status` VARCHAR(10) NOT NULL,
  `review_note` VARCHAR(200) NOT NULL DEFAULT '',
  `report_count` INT NOT NULL DEFAULT 0,
  `clear_votes` INT NOT NULL DEFAULT 0,
  `clever_votes` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `solution_posts_author_key` (`bank_question_id`, `author_id`),
  KEY `solution_posts_question_idx` (`bank_question_id`, `status`),
  KEY `solution_posts_status_idx` (`status`, `updated_at`),
  FOREIGN KEY (`bank_question_id`) REFERENCES `bank_questions` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`author_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `solution_votes` (
  `post_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `kind` VARCHAR(10) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`post_id`, `user_id`, `kind`),
  FOREIGN KEY (`post_id`) REFERENCES `solution_posts` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `solution_reports` (
  `post_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `reason` VARCHAR(200) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`post_id`, `user_id`),
  FOREIGN KEY (`post_id`) REFERENCES `solution_posts` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `moderation_terms` (
  `term` VARCHAR(50) NOT NULL,
  `category` VARCHAR(20) NOT NULL,
  `action` VARCHAR(10) NOT NULL,
  `created_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`term`),
  FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `moderation_log` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `target_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `event` VARCHAR(20) NOT NULL,
  `categories` VARCHAR(200) NOT NULL DEFAULT '',
  `terms` VARCHAR(500) NOT NULL DEFAULT '',
  `excerpt` VARCHAR(300) NOT NULL DEFAULT '',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `moderation_log_created_idx` (`created_at`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
