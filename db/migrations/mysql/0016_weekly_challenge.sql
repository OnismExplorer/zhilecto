-- Mirrors db/migrations/postgres/0038_weekly_challenge.sql (formats are kept by the application).
CREATE TABLE IF NOT EXISTS `weekly_challenges` (
  `week` VARCHAR(10) NOT NULL,
  `track` VARCHAR(20) NOT NULL,
  `question_ids` VARCHAR(2000) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`week`, `track`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `challenge_entries` (
  `week` VARCHAR(10) NOT NULL,
  `track` VARCHAR(20) NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `exam_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `counted` TINYINT(1) NOT NULL,
  `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `submitted_at` DATETIME(3),
  `correct` INT,
  `total` INT,
  `elapsed_ms` BIGINT,
  PRIMARY KEY (`week`, `track`, `user_id`),
  KEY `challenge_entries_user_idx` (`user_id`, `week`),
  KEY `challenge_entries_exam_idx` (`exam_id`),
  FOREIGN KEY (`week`, `track`) REFERENCES `weekly_challenges` (`week`, `track`) ON DELETE CASCADE,
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
