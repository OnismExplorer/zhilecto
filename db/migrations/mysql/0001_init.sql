-- MySQL 5.7 and 8.0 initial schema. Use InnoDB for foreign keys and row locks.
-- The trigger bodies also enforce CHECK constraints on MySQL 5.7.
-- Statements are separated by the MySQL client DELIMITER command below.
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS `users` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `email` VARCHAR(320) NOT NULL,
  `password_hash` LONGTEXT,
  `display_name` VARCHAR(50),
  `avatar_url` VARCHAR(500),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `disabled_at` DATETIME(3),
  PRIMARY KEY (`id`),
  `email_folded` VARCHAR(320),
  UNIQUE KEY `users_email_key` (`email_folded`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `auth_sessions` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `token_hash` VARCHAR(64) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `last_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `expires_at` DATETIME(3) NOT NULL,
  `user_agent` LONGTEXT,
  `wechat_app_id` LONGTEXT,
  PRIMARY KEY (`id`),
  UNIQUE KEY `auth_sessions_uq_1` (`token_hash`),
  KEY `auth_sessions_user_idx` (`user_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `profiles` (
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `timezone` VARCHAR(64) NOT NULL DEFAULT 'Asia/Shanghai',
  `daily_new_limit` INT NOT NULL DEFAULT 5,
  `scheduler` LONGTEXT,
  `scheduler_params` JSON,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `version` INT NOT NULL DEFAULT 1,
  `daily_goal` INT NOT NULL DEFAULT 10,
  `reminder_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `reminder_time` LONGTEXT,
  `last_reminded_on` LONGTEXT,
  `practice_presets` JSON,
  `rest_cards` INT NOT NULL DEFAULT 0,
  `rest_granted_week` LONGTEXT,
  `card_theme` VARCHAR(40) NOT NULL DEFAULT '',
  `avatar_frame` VARCHAR(40) NOT NULL DEFAULT '',
  PRIMARY KEY (`owner_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `topics` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `name` VARCHAR(50) NOT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `version` INT NOT NULL DEFAULT 1,
  `description` LONGTEXT,
  `parent_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `color` LONGTEXT,
  PRIMARY KEY (`id`),
  UNIQUE KEY `topics_uq_2` (`owner_id`, `id`),
  `name_folded` VARCHAR(50),
  UNIQUE KEY `topics_owner_name_key` (`owner_id`, `name_folded`),
  KEY `topics_parent_idx` (`owner_id`, `parent_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`parent_id`) REFERENCES `topics` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `tags` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `name` VARCHAR(30) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `description` LONGTEXT,
  `color` LONGTEXT,
  PRIMARY KEY (`id`),
  UNIQUE KEY `tags_uq_1` (`owner_id`, `id`),
  `name_folded` VARCHAR(30),
  UNIQUE KEY `tags_owner_name_key` (`owner_id`, `name_folded`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `questions` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `topic_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `external_id` VARCHAR(100),
  `prompt` LONGTEXT NOT NULL,
  `key_points_md` LONGTEXT,
  `answer_md` LONGTEXT NOT NULL,
  `personal_answer_md` LONGTEXT,
  `pitfalls_md` LONGTEXT,
  `difficulty` LONGTEXT,
  `source_url` LONGTEXT,
  `source_note` VARCHAR(500),
  `archived_at` DATETIME(3),
  `starred_at` DATETIME(3),
  `origin_bank_question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `origin_version` INT,
  `origin_local_version` INT,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `version` INT NOT NULL DEFAULT 1,
  `type` VARCHAR(16) NOT NULL DEFAULT 'essay',
  `options` JSON,
  `answer_key` JSON,
  `title` VARCHAR(200) NOT NULL DEFAULT '',
  `judge_cases` JSON,
  PRIMARY KEY (`id`),
  UNIQUE KEY `questions_uq_8` (`owner_id`, `id`),
  KEY `questions_owner_starred_idx` (`owner_id`, `starred_at`),
  UNIQUE KEY `questions_owner_origin_key` (`owner_id`, `origin_bank_question_id`),
  UNIQUE KEY `questions_owner_external_key` (`owner_id`, `external_id`),
  KEY `questions_owner_topic_idx` (`owner_id`, `topic_id`),
  KEY `questions_owner_updated_idx` (`owner_id`, `updated_at`),
  KEY `questions_owner_created_idx` (`owner_id`, `created_at`),
  KEY `questions_topic_idx` (`topic_id`),
  KEY `questions_owner_type_idx` (`owner_id`, `type`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`topic_id`) REFERENCES `topics` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `knowledge_items` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `topic_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `title` VARCHAR(200) NOT NULL,
  `summary` VARCHAR(300) NOT NULL DEFAULT '',
  `body_md` LONGTEXT NOT NULL,
  `source_url` LONGTEXT,
  `source_note` VARCHAR(500),
  `archived_at` DATETIME(3),
  `starred_at` DATETIME(3),
  `last_viewed_at` DATETIME(3),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `version` INT NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `knowledge_items_uq_3` (`owner_id`, `id`),
  KEY `knowledge_owner_topic_idx` (`owner_id`, `topic_id`),
  KEY `knowledge_owner_updated_idx` (`owner_id`, `updated_at`),
  KEY `knowledge_topic_idx` (`topic_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`topic_id`) REFERENCES `topics` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `question_tags` (
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tag_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`question_id`, `tag_id`),
  KEY `question_tags_tag_idx` (`tag_id`),
  FOREIGN KEY (`owner_id`, `question_id`) REFERENCES `questions` (`owner_id`, `id`) ON DELETE CASCADE,
  FOREIGN KEY (`owner_id`, `tag_id`) REFERENCES `tags` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `knowledge_tags` (
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `knowledge_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tag_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`knowledge_id`, `tag_id`),
  KEY `knowledge_tags_tag_idx` (`tag_id`),
  FOREIGN KEY (`owner_id`, `knowledge_id`) REFERENCES `knowledge_items` (`owner_id`, `id`) ON DELETE CASCADE,
  FOREIGN KEY (`owner_id`, `tag_id`) REFERENCES `tags` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `question_knowledge` (
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `knowledge_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`question_id`, `knowledge_id`),
  KEY `question_knowledge_knowledge_idx` (`knowledge_id`),
  FOREIGN KEY (`owner_id`, `question_id`) REFERENCES `questions` (`owner_id`, `id`) ON DELETE CASCADE,
  FOREIGN KEY (`owner_id`, `knowledge_id`) REFERENCES `knowledge_items` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `practice_sessions` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `kind` VARCHAR(40) NOT NULL,
  `target_count` INT NOT NULL,
  `filter_snapshot` JSON,
  `status` VARCHAR(40) NOT NULL DEFAULT 'active',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `ended_at` DATETIME(3),
  `version` INT NOT NULL DEFAULT 1,
  `elapsed_ms` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `practice_sessions_uq_2` (`owner_id`, `id`),
  `open_owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  UNIQUE KEY `practice_sessions_one_open_key` (`open_owner_id`),
  KEY `practice_sessions_owner_created_idx` (`owner_id`, `created_at`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `practice_session_items` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `session_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `position` INT NOT NULL,
  `status` VARCHAR(40) NOT NULL DEFAULT 'pending',
  `rating` LONGTEXT,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `option_order` JSON,
  `response` JSON,
  `is_correct` TINYINT(1),
  `score` DOUBLE,
  `ai_feedback` JSON,
  `ai_review` JSON,
  PRIMARY KEY (`id`),
  UNIQUE KEY `practice_session_items_uq_3` (`owner_id`, `id`),
  UNIQUE KEY `practice_session_items_uq_2` (`session_id`, `position`),
  UNIQUE KEY `practice_session_items_uq_1` (`session_id`, `question_id`),
  KEY `practice_session_items_question_idx` (`question_id`),
  FOREIGN KEY (`owner_id`, `session_id`) REFERENCES `practice_sessions` (`owner_id`, `id`) ON DELETE CASCADE,
  FOREIGN KEY (`owner_id`, `question_id`) REFERENCES `questions` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `review_states` (
  `question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `last_rating` LONGTEXT,
  `familiar_streak` INT NOT NULL DEFAULT 0,
  `review_count` INT NOT NULL DEFAULT 0,
  `last_reviewed_at` DATETIME(3),
  `due_at` DATETIME(3),
  `stability` DOUBLE,
  `memory_difficulty` DOUBLE,
  `version` INT NOT NULL DEFAULT 1,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`question_id`),
  KEY `review_states_owner_due_idx` (`owner_id`, `due_at`),
  FOREIGN KEY (`owner_id`, `question_id`) REFERENCES `questions` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `review_logs` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `rating` LONGTEXT NOT NULL,
  `reviewed_at` DATETIME(3) NOT NULL,
  `previous_due_at` DATETIME(3),
  `next_due_at` DATETIME(3) NOT NULL,
  `interval_seconds` INT NOT NULL,
  `familiar_streak` INT NOT NULL,
  `was_new` TINYINT(1) NOT NULL,
  `algorithm_version` LONGTEXT NOT NULL,
  `request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `session_item_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `source` LONGTEXT,
  `stability` DOUBLE,
  `memory_difficulty` DOUBLE,
  `undo_data` JSON,
  PRIMARY KEY (`id`),
  UNIQUE KEY `review_logs_uq_3` (`owner_id`, `request_id`),
  UNIQUE KEY `review_logs_session_item_key` (`session_item_id`),
  KEY `review_logs_owner_reviewed_idx` (`owner_id`, `reviewed_at`),
  KEY `review_logs_question_idx` (`question_id`, `reviewed_at`),
  FOREIGN KEY (`session_item_id`) REFERENCES `practice_session_items` (`id`) ON DELETE SET NULL,
  FOREIGN KEY (`owner_id`, `question_id`) REFERENCES `questions` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `review_reset_events` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `reset_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `previous_state` JSON,
  PRIMARY KEY (`id`),
  KEY `review_reset_events_question_idx` (`question_id`, `reset_at`),
  FOREIGN KEY (`owner_id`, `question_id`) REFERENCES `questions` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `import_jobs` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `kind` VARCHAR(40) NOT NULL,
  `file_name` LONGTEXT,
  `file_digest` LONGTEXT,
  `result` JSON NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `import_jobs_uq_0` (`owner_id`, `request_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `oauth_accounts` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `provider` VARCHAR(32) NOT NULL,
  `provider_user_id` VARCHAR(100) NOT NULL,
  `login` VARCHAR(100),
  `email` VARCHAR(320),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `last_login_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `oauth_accounts_uq_1` (`provider`, `provider_user_id`),
  UNIQUE KEY `oauth_accounts_uq_0` (`user_id`, `provider`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `login_attempts` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `key_hash` VARCHAR(64) NOT NULL,
  `attempted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `login_attempts_key_idx` (`key_hash`, `attempted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `knowledge_review_states` (
  `knowledge_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `last_rating` LONGTEXT,
  `familiar_streak` INT NOT NULL DEFAULT 0,
  `review_count` INT NOT NULL DEFAULT 0,
  `last_reviewed_at` DATETIME(3),
  `due_at` DATETIME(3),
  `stability` DOUBLE,
  `memory_difficulty` DOUBLE,
  `version` INT NOT NULL DEFAULT 1,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`knowledge_id`),
  KEY `knowledge_review_states_owner_due_idx` (`owner_id`, `due_at`),
  FOREIGN KEY (`owner_id`, `knowledge_id`) REFERENCES `knowledge_items` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `knowledge_review_logs` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `knowledge_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `rating` LONGTEXT NOT NULL,
  `reviewed_at` DATETIME(3) NOT NULL,
  `next_due_at` DATETIME(3) NOT NULL,
  `interval_seconds` INT NOT NULL,
  `was_new` TINYINT(1) NOT NULL,
  `algorithm_version` LONGTEXT NOT NULL,
  `request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `knowledge_review_logs_uq_1` (`owner_id`, `request_id`),
  KEY `knowledge_review_logs_owner_idx` (`owner_id`, `reviewed_at`),
  FOREIGN KEY (`owner_id`, `knowledge_id`) REFERENCES `knowledge_items` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `attachments` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `kind` VARCHAR(40) NOT NULL,
  `mime` VARCHAR(100) NOT NULL,
  `byte_size` INT NOT NULL,
  `sha256` VARCHAR(64) NOT NULL,
  `file_name` VARCHAR(255),
  `data` LONGBLOB NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `attachments_uq_2` (`owner_id`, `id`),
  UNIQUE KEY `attachments_uq_1` (`owner_id`, `sha256`),
  KEY `attachments_owner_created_idx` (`owner_id`, `created_at`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `offline_packs` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `question_count` INT NOT NULL,
  `filter` JSON,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `offline_packs_uq_0` (`owner_id`, `id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `study_plans` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `name` VARCHAR(60) NOT NULL,
  `target_role` VARCHAR(60) NOT NULL DEFAULT '',
  `target_date` LONGTEXT,
  `daily_goal` INT NOT NULL DEFAULT 10,
  `notes` LONGTEXT,
  `status` VARCHAR(40) NOT NULL DEFAULT 'active',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `version` INT NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `study_plans_uq_0` (`owner_id`, `id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `study_plan_topics` (
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `plan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `topic_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`plan_id`, `topic_id`),
  FOREIGN KEY (`owner_id`, `plan_id`) REFERENCES `study_plans` (`owner_id`, `id`) ON DELETE CASCADE,
  FOREIGN KEY (`owner_id`, `topic_id`) REFERENCES `topics` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `ai_drafts` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `kind` VARCHAR(40) NOT NULL,
  `status` VARCHAR(40) NOT NULL DEFAULT 'pending',
  `title` VARCHAR(200) NOT NULL,
  `source_question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `payload` JSON NOT NULL,
  `model` VARCHAR(100) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `version` INT NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  KEY `ai_drafts_owner_status_idx` (`owner_id`, `status`, `created_at`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `interview_sessions` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `title` VARCHAR(100) NOT NULL,
  `mode` LONGTEXT NOT NULL,
  `seconds_per_question` INT,
  `status` VARCHAR(40) NOT NULL DEFAULT 'active',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `ended_at` DATETIME(3),
  `ai_followups` TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `interview_sessions_uq_1` (`owner_id`, `id`),
  KEY `interview_sessions_owner_idx` (`owner_id`, `created_at`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `interview_answers` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `session_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `position` INT NOT NULL,
  `status` VARCHAR(40) NOT NULL DEFAULT 'pending',
  `audio_attachment_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `transcript` LONGTEXT,
  `duration_ms` INT,
  `rating` LONGTEXT,
  `answered_at` DATETIME(3),
  `rated_at` DATETIME(3),
  `followups` JSON,
  `ai_feedback` JSON,
  PRIMARY KEY (`id`),
  UNIQUE KEY `interview_answers_uq_0` (`session_id`, `position`),
  FOREIGN KEY (`audio_attachment_id`) REFERENCES `attachments` (`id`) ON DELETE SET NULL,
  FOREIGN KEY (`owner_id`, `session_id`) REFERENCES `interview_sessions` (`owner_id`, `id`) ON DELETE CASCADE,
  FOREIGN KEY (`owner_id`, `question_id`) REFERENCES `questions` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `banks` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `name` VARCHAR(60) NOT NULL,
  `description` LONGTEXT,
  `share_token` VARCHAR(64),
  `invite_token` VARCHAR(64),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `version` INT NOT NULL DEFAULT 1,
  `official` TINYINT(1) NOT NULL DEFAULT 0,
  `category` VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  UNIQUE KEY `banks_uq_2` (`share_token`),
  UNIQUE KEY `banks_uq_1` (`invite_token`),
  KEY `banks_official_idx` (`category`, `updated_at`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `bank_members` (
  `bank_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `role` LONGTEXT NOT NULL,
  `joined_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`bank_id`, `user_id`),
  KEY `bank_members_user_idx` (`user_id`),
  FOREIGN KEY (`bank_id`) REFERENCES `banks` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `bank_questions` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `bank_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `prompt` LONGTEXT NOT NULL,
  `key_points_md` LONGTEXT,
  `answer_md` LONGTEXT NOT NULL,
  `pitfalls_md` LONGTEXT,
  `difficulty` LONGTEXT,
  `topic_name` VARCHAR(50) NOT NULL DEFAULT '',
  `tag_names` JSON,
  `created_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `updated_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `archived_at` DATETIME(3),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `version` INT NOT NULL DEFAULT 1,
  `type` VARCHAR(16) NOT NULL DEFAULT 'essay',
  `options` JSON,
  `answer_key` JSON,
  `contributed_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  PRIMARY KEY (`id`),
  KEY `bank_questions_bank_idx` (`bank_id`, `updated_at`),
  FOREIGN KEY (`bank_id`) REFERENCES `banks` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  FOREIGN KEY (`contributed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `bank_subscriptions` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `bank_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `last_synced_at` DATETIME(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `bank_subscriptions_uq_0` (`owner_id`, `bank_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `exams` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `title` VARCHAR(100) NOT NULL,
  `config` JSON,
  `duration_seconds` INT,
  `status` VARCHAR(40) NOT NULL DEFAULT 'active',
  `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `deadline_at` DATETIME(3),
  `submitted_at` DATETIME(3),
  `auto_submitted` TINYINT(1) NOT NULL DEFAULT 0,
  `elapsed_ms` INT,
  PRIMARY KEY (`id`),
  UNIQUE KEY `exams_uq_1` (`owner_id`, `id`),
  KEY `exams_owner_started_idx` (`owner_id`, `started_at`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `exam_items` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `exam_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `position` INT NOT NULL,
  `option_order` JSON,
  `response` JSON,
  `flagged` TINYINT(1) NOT NULL DEFAULT 0,
  `is_correct` TINYINT(1),
  `score` DOUBLE,
  `self_rating` LONGTEXT,
  `ai_feedback` JSON,
  `answered_at` DATETIME(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `exam_items_uq_1` (`exam_id`, `position`),
  UNIQUE KEY `exam_items_uq_0` (`exam_id`, `question_id`),
  FOREIGN KEY (`owner_id`, `exam_id`) REFERENCES `exams` (`owner_id`, `id`) ON DELETE CASCADE,
  FOREIGN KEY (`owner_id`, `question_id`) REFERENCES `questions` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `wrong_book` (
  `question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `wrong_count` INT NOT NULL DEFAULT 1,
  `correct_streak` INT NOT NULL DEFAULT 0,
  `last_source` LONGTEXT NOT NULL,
  `added_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `last_wrong_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `resolved_at` DATETIME(3),
  PRIMARY KEY (`question_id`),
  KEY `wrong_book_owner_idx` (`owner_id`, `resolved_at`, `last_wrong_at`),
  FOREIGN KEY (`owner_id`, `question_id`) REFERENCES `questions` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `ai_usage` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `kind` VARCHAR(40) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `ai_usage_owner_created_idx` (`owner_id`, `created_at`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `ai_coding_submissions` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `input_hash` LONGTEXT NOT NULL,
  `mode` LONGTEXT NOT NULL,
  `content` LONGTEXT NOT NULL,
  `planned_trials` INT NOT NULL,
  `snapshot` JSON NOT NULL,
  `trials` JSON,
  `status` VARCHAR(40) NOT NULL DEFAULT 'queued',
  `error` LONGTEXT,
  `lease_token` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `lease_until` DATETIME(3),
  `created_at` DATETIME(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ai_coding_submissions_uq_1` (`owner_id`, `request_id`),
  KEY `ai_coding_queue` (`owner_id`, `status`, `created_at`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`owner_id`, `question_id`) REFERENCES `questions` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `system_administrators` (
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`user_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `system_settings` (
  `id` INT NOT NULL,
  `deployment_mode` LONGTEXT,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `ai_model_settings` (
  `scope` VARCHAR(64) NOT NULL,
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `model` LONGTEXT NOT NULL,
  `base_url` LONGTEXT,
  `encrypted_key` LONGTEXT NOT NULL,
  `enabled` TINYINT(1) NOT NULL DEFAULT true,
  `source` LONGTEXT,
  `provider` VARCHAR(32) NOT NULL DEFAULT 'anthropic',
  PRIMARY KEY (`scope`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `ai_access_requests` (
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `status` VARCHAR(40) NOT NULL,
  `reason` LONGTEXT NOT NULL,
  `review_note` LONGTEXT,
  `reviewed_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`user_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `activity_days` (
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `day` VARCHAR(10) NOT NULL,
  `count` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`owner_id`, `day`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `push_subscriptions` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `endpoint` TEXT NOT NULL,
  `user_agent` VARCHAR(300) NOT NULL DEFAULT '',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `last_sent_at` DATETIME(3),
  `failures` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  `endpoint_hash` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
  UNIQUE KEY `push_subscriptions_uq_1` (`endpoint_hash`),
  KEY `push_subscriptions_owner_idx` (`owner_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `code_submissions` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `session_item_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `language` VARCHAR(20) NOT NULL,
  `code` LONGTEXT NOT NULL,
  `verdict` LONGTEXT NOT NULL,
  `passed` INT NOT NULL,
  `total` INT NOT NULL,
  `attempt` INT NOT NULL DEFAULT 1,
  `judged_by` LONGTEXT NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `code_submissions_question_idx` (`owner_id`, `question_id`, `created_at`),
  KEY `code_submissions_item_idx` (`session_item_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`session_item_id`) REFERENCES `practice_session_items` (`id`) ON DELETE SET NULL,
  FOREIGN KEY (`owner_id`, `question_id`) REFERENCES `questions` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `question_notes` (
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `body_md` LONGTEXT NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`question_id`),
  KEY `question_notes_owner_idx` (`owner_id`, `updated_at`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`owner_id`, `question_id`) REFERENCES `questions` (`owner_id`, `id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `rest_days` (
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `day` VARCHAR(10) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`owner_id`, `day`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `share_cards` (
  `token` VARCHAR(80) NOT NULL,
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `kind` VARCHAR(40) NOT NULL,
  `ref_id` VARCHAR(80) NOT NULL,
  `data` JSON NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `revoked_at` DATETIME(3),
  PRIMARY KEY (`token`),
  UNIQUE KEY `share_cards_ref_key` (`owner_id`, `kind`, `ref_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `point_ledger` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `delta` INT NOT NULL,
  `reason` VARCHAR(64) NOT NULL,
  `ref` VARCHAR(191),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `point_ledger_owner_idx` (`owner_id`, `created_at`),
  UNIQUE KEY `point_ledger_once` (`owner_id`, `reason`, `ref`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `reward_unlocks` (
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `item` VARCHAR(96) NOT NULL,
  `unlocked_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`owner_id`, `item`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `bank_contributions` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `bank_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `payload` JSON NOT NULL,
  `note` VARCHAR(500) NOT NULL DEFAULT '',
  `status` VARCHAR(40) NOT NULL DEFAULT 'pending',
  `review_note` VARCHAR(500) NOT NULL DEFAULT '',
  `reviewed_at` DATETIME(3),
  `bank_question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `points` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `bank_contributions_owner_idx` (`owner_id`, `created_at`),
  KEY `bank_contributions_pending_idx` (`created_at`),
  `current_question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  UNIQUE KEY `bank_contributions_once` (`owner_id`, `bank_id`, `current_question_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS `wechat_accounts` (
  `app_id` VARCHAR(32) NOT NULL,
  `open_id` VARCHAR(128) NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`app_id`, `open_id`),
  UNIQUE KEY `wechat_accounts_uq_0` (`app_id`, `user_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

SET FOREIGN_KEY_CHECKS = 1;

INSERT INTO system_settings (id, deployment_mode) VALUES (1, 'private') ON DUPLICATE KEY UPDATE id = id;

DELIMITER $$

CREATE TRIGGER `zl_users_ins` BEFORE INSERT ON `users` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  SET NEW.`email_folded` = LOWER(NEW.`email`);
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`email`) BETWEEN 3 AND 320) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`display_name` IS NULL OR CHAR_LENGTH(NEW.`display_name`) <= 50) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`avatar_url` IS NULL OR CHAR_LENGTH(NEW.`avatar_url`) <= 500) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'users' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_users_upd` BEFORE UPDATE ON `users` FOR EACH ROW
BEGIN
  SET NEW.`email_folded` = LOWER(NEW.`email`);
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`email`) BETWEEN 3 AND 320) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`display_name` IS NULL OR CHAR_LENGTH(NEW.`display_name`) <= 50) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`avatar_url` IS NULL OR CHAR_LENGTH(NEW.`avatar_url`) <= 500) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'users' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_auth_sessions_ins` BEFORE INSERT ON `auth_sessions` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
END$$

CREATE TRIGGER `zl_auth_sessions_upd` BEFORE UPDATE ON `auth_sessions` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
END$$

CREATE TRIGGER `zl_profiles_ins` BEFORE INSERT ON `profiles` FOR EACH ROW
BEGIN
  IF NEW.`scheduler` IS NULL THEN SET NEW.`scheduler` = 'fixed'; END IF;
  IF NEW.`scheduler_params` IS NULL THEN SET NEW.`scheduler_params` = '{}'; END IF;
  IF NEW.`reminder_time` IS NULL THEN SET NEW.`reminder_time` = '20:00'; END IF;
  IF NEW.`practice_presets` IS NULL THEN SET NEW.`practice_presets` = '[]'; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`scheduler` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`scheduler_params` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`reminder_time` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`practice_presets` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`timezone`) <= 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`daily_new_limit` BETWEEN 0 AND 20) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`scheduler` IN ('fixed', 'fsrs')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`daily_goal` BETWEEN 1 AND 200) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`reminder_time`) = 5 AND NEW.`reminder_time` BETWEEN '00:00' AND '23:59') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`last_reminded_on` IS NULL OR CHAR_LENGTH(NEW.`last_reminded_on`) = 10) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`rest_cards` BETWEEN 0 AND 5) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`rest_granted_week` IS NULL OR NEW.`rest_granted_week` REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`card_theme`) <= 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`avatar_frame`) <= 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'profiles' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`owner_id`)); END IF;
END$$

CREATE TRIGGER `zl_profiles_upd` BEFORE UPDATE ON `profiles` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`scheduler` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`scheduler_params` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`reminder_time` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`practice_presets` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`timezone`) <= 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`daily_new_limit` BETWEEN 0 AND 20) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`scheduler` IN ('fixed', 'fsrs')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`daily_goal` BETWEEN 1 AND 200) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`reminder_time`) = 5 AND NEW.`reminder_time` BETWEEN '00:00' AND '23:59') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`last_reminded_on` IS NULL OR CHAR_LENGTH(NEW.`last_reminded_on`) = 10) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`rest_cards` BETWEEN 0 AND 5) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`rest_granted_week` IS NULL OR NEW.`rest_granted_week` REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`card_theme`) <= 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`avatar_frame`) <= 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'profiles' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`owner_id`)); END IF;
END$$

CREATE TRIGGER `zl_profiles_del` BEFORE DELETE ON `profiles` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_topics_ins` BEFORE INSERT ON `topics` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`description` IS NULL THEN SET NEW.`description` = ''; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  SET NEW.`name_folded` = LOWER(NEW.`name`);
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`description` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`name`)) BETWEEN 1 AND 50) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`description`) <= 2000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`color` IN ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink') OR NEW.`color` REGEXP '^[#][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]$') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NEW.parent_id IS NOT NULL AND (NEW.parent_id = NEW.id OR NOT EXISTS (SELECT 1 FROM topics WHERE id = NEW.parent_id AND owner_id = NEW.owner_id)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FOREIGN KEY constraint failed'; END IF;
  IF @zl_return_table = 'topics' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_topics_upd` BEFORE UPDATE ON `topics` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  SET NEW.`name_folded` = LOWER(NEW.`name`);
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`description` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`name`)) BETWEEN 1 AND 50) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`description`) <= 2000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`color` IN ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink') OR NEW.`color` REGEXP '^[#][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]$') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NEW.parent_id IS NOT NULL AND (NEW.parent_id = NEW.id OR NOT EXISTS (SELECT 1 FROM topics WHERE id = NEW.parent_id AND owner_id = NEW.owner_id)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FOREIGN KEY constraint failed'; END IF;
  IF @zl_return_table = 'topics' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_topics_del` BEFORE DELETE ON `topics` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_tags_ins` BEFORE INSERT ON `tags` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`description` IS NULL THEN SET NEW.`description` = ''; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  SET NEW.`name_folded` = LOWER(NEW.`name`);
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`description` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`name`)) BETWEEN 1 AND 30) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`description`) <= 2000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`color` IN ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink') OR NEW.`color` REGEXP '^[#][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]$') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'tags' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_tags_upd` BEFORE UPDATE ON `tags` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  SET NEW.`name_folded` = LOWER(NEW.`name`);
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`description` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`name`)) BETWEEN 1 AND 30) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`description`) <= 2000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`color` IN ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink') OR NEW.`color` REGEXP '^[#][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]$') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'tags' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_tags_del` BEFORE DELETE ON `tags` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_questions_ins` BEFORE INSERT ON `questions` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`key_points_md` IS NULL THEN SET NEW.`key_points_md` = ''; END IF;
  IF NEW.`personal_answer_md` IS NULL THEN SET NEW.`personal_answer_md` = ''; END IF;
  IF NEW.`pitfalls_md` IS NULL THEN SET NEW.`pitfalls_md` = ''; END IF;
  IF NEW.`difficulty` IS NULL THEN SET NEW.`difficulty` = 'medium'; END IF;
  IF NEW.`judge_cases` IS NULL THEN SET NEW.`judge_cases` = '[]'; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`key_points_md` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`personal_answer_md` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`pitfalls_md` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`difficulty` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`judge_cases` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`external_id` IS NULL OR CHAR_LENGTH(NEW.`external_id`) BETWEEN 1 AND 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`prompt`)) BETWEEN 1 AND 10000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`key_points_md`) <= 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`answer_md`)) BETWEEN 1 AND 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`personal_answer_md`) <= 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`pitfalls_md`) <= 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`difficulty` IN ('easy', 'medium', 'hard')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`source_url` IS NULL OR CHAR_LENGTH(NEW.`source_url`) <= 2000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`source_note` IS NULL OR CHAR_LENGTH(NEW.`source_note`) <= 500) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`type` IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`title`)<=200) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NEW.topic_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM topics WHERE id = NEW.topic_id AND owner_id = NEW.owner_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FOREIGN KEY constraint failed'; END IF;
  IF @zl_return_table = 'questions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_questions_upd` BEFORE UPDATE ON `questions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`key_points_md` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`personal_answer_md` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`pitfalls_md` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`difficulty` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`judge_cases` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`external_id` IS NULL OR CHAR_LENGTH(NEW.`external_id`) BETWEEN 1 AND 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`prompt`)) BETWEEN 1 AND 10000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`key_points_md`) <= 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`answer_md`)) BETWEEN 1 AND 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`personal_answer_md`) <= 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`pitfalls_md`) <= 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`difficulty` IN ('easy', 'medium', 'hard')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`source_url` IS NULL OR CHAR_LENGTH(NEW.`source_url`) <= 2000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`source_note` IS NULL OR CHAR_LENGTH(NEW.`source_note`) <= 500) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`type` IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`title`)<=200) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NEW.topic_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM topics WHERE id = NEW.topic_id AND owner_id = NEW.owner_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FOREIGN KEY constraint failed'; END IF;
  IF @zl_return_table = 'questions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_questions_del` BEFORE DELETE ON `questions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_knowledge_items_ins` BEFORE INSERT ON `knowledge_items` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`title`)) BETWEEN 1 AND 200) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`summary`) <= 300) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`body_md`)) BETWEEN 1 AND 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`source_url` IS NULL OR CHAR_LENGTH(NEW.`source_url`) <= 2000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`source_note` IS NULL OR CHAR_LENGTH(NEW.`source_note`) <= 500) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NEW.topic_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM topics WHERE id = NEW.topic_id AND owner_id = NEW.owner_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FOREIGN KEY constraint failed'; END IF;
  IF @zl_return_table = 'knowledge_items' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_knowledge_items_upd` BEFORE UPDATE ON `knowledge_items` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`title`)) BETWEEN 1 AND 200) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`summary`) <= 300) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`body_md`)) BETWEEN 1 AND 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`source_url` IS NULL OR CHAR_LENGTH(NEW.`source_url`) <= 2000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`source_note` IS NULL OR CHAR_LENGTH(NEW.`source_note`) <= 500) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NEW.topic_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM topics WHERE id = NEW.topic_id AND owner_id = NEW.owner_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FOREIGN KEY constraint failed'; END IF;
  IF @zl_return_table = 'knowledge_items' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_knowledge_items_del` BEFORE DELETE ON `knowledge_items` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_question_tags_ins` BEFORE INSERT ON `question_tags` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_question_tags_upd` BEFORE UPDATE ON `question_tags` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_question_tags_del` BEFORE DELETE ON `question_tags` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_knowledge_tags_ins` BEFORE INSERT ON `knowledge_tags` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_knowledge_tags_upd` BEFORE UPDATE ON `knowledge_tags` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_knowledge_tags_del` BEFORE DELETE ON `knowledge_tags` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_question_knowledge_ins` BEFORE INSERT ON `question_knowledge` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_question_knowledge_upd` BEFORE UPDATE ON `question_knowledge` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_question_knowledge_del` BEFORE DELETE ON `question_knowledge` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_practice_sessions_ins` BEFORE INSERT ON `practice_sessions` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`filter_snapshot` IS NULL THEN SET NEW.`filter_snapshot` = '{}'; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  SET NEW.`open_owner_id` = CASE WHEN NEW.status IN ('active', 'paused') THEN NEW.owner_id END;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`filter_snapshot` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`kind` IN ('daily', 'custom')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`target_count` BETWEEN 1 AND 50) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('active', 'paused', 'completed', 'abandoned')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`elapsed_ms` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'practice_sessions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_practice_sessions_upd` BEFORE UPDATE ON `practice_sessions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  SET NEW.`open_owner_id` = CASE WHEN NEW.status IN ('active', 'paused') THEN NEW.owner_id END;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`filter_snapshot` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`kind` IN ('daily', 'custom')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`target_count` BETWEEN 1 AND 50) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('active', 'paused', 'completed', 'abandoned')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`elapsed_ms` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'practice_sessions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_practice_sessions_del` BEFORE DELETE ON `practice_sessions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_practice_session_items_ins` BEFORE INSERT ON `practice_session_items` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`status` IN ('pending', 'rated', 'skipped', 'unavailable')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`score` IS NULL OR (NEW.`score` >= 0 AND NEW.`score` <= 1)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_practice_session_items_upd` BEFORE UPDATE ON `practice_session_items` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`status` IN ('pending', 'rated', 'skipped', 'unavailable')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`score` IS NULL OR (NEW.`score` >= 0 AND NEW.`score` <= 1)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_practice_session_items_del` BEFORE DELETE ON `practice_session_items` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_review_states_ins` BEFORE INSERT ON `review_states` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (NEW.`last_rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`familiar_streak` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`review_count` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'review_states' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`question_id`)); END IF;
END$$

CREATE TRIGGER `zl_review_states_upd` BEFORE UPDATE ON `review_states` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (NEW.`last_rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`familiar_streak` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`review_count` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'review_states' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`question_id`)); END IF;
END$$

CREATE TRIGGER `zl_review_states_del` BEFORE DELETE ON `review_states` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_review_logs_ins` BEFORE INSERT ON `review_logs` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`source` IS NULL THEN SET NEW.`source` = 'practice'; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`source` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`interval_seconds` BETWEEN 1 AND 2147483647) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`familiar_streak` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`source` IN ('practice', 'offline', 'interview')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NEW.session_item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM practice_session_items WHERE id = NEW.session_item_id AND owner_id = NEW.owner_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FOREIGN KEY constraint failed'; END IF;
END$$

CREATE TRIGGER `zl_review_logs_upd` BEFORE UPDATE ON `review_logs` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`source` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`interval_seconds` BETWEEN 1 AND 2147483647) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`familiar_streak` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`source` IN ('practice', 'offline', 'interview')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NEW.session_item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM practice_session_items WHERE id = NEW.session_item_id AND owner_id = NEW.owner_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FOREIGN KEY constraint failed'; END IF;
END$$

CREATE TRIGGER `zl_review_logs_del` BEFORE DELETE ON `review_logs` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_review_reset_events_ins` BEFORE INSERT ON `review_reset_events` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`previous_state` IS NULL THEN SET NEW.`previous_state` = '{}'; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`previous_state` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
END$$

CREATE TRIGGER `zl_review_reset_events_upd` BEFORE UPDATE ON `review_reset_events` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`previous_state` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
END$$

CREATE TRIGGER `zl_review_reset_events_del` BEFORE DELETE ON `review_reset_events` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_import_jobs_ins` BEFORE INSERT ON `import_jobs` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`kind` IN ('questions_csv', 'questions_xlsx', 'knowledge_md', 'knowledge_batch', 'backup_restore', 'backup_merge', 'offline_sync')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'import_jobs' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_import_jobs_upd` BEFORE UPDATE ON `import_jobs` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`kind` IN ('questions_csv', 'questions_xlsx', 'knowledge_md', 'knowledge_batch', 'backup_restore', 'backup_merge', 'offline_sync')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'import_jobs' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_import_jobs_del` BEFORE DELETE ON `import_jobs` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_oauth_accounts_ins` BEFORE INSERT ON `oauth_accounts` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`provider` IN ('github')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`provider_user_id`) BETWEEN 1 AND 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`login` IS NULL OR CHAR_LENGTH(NEW.`login`) <= 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`email` IS NULL OR CHAR_LENGTH(NEW.`email`) <= 320) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_oauth_accounts_upd` BEFORE UPDATE ON `oauth_accounts` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`provider` IN ('github')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`provider_user_id`) BETWEEN 1 AND 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`login` IS NULL OR CHAR_LENGTH(NEW.`login`) <= 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`email` IS NULL OR CHAR_LENGTH(NEW.`email`) <= 320) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_knowledge_review_states_ins` BEFORE INSERT ON `knowledge_review_states` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (NEW.`last_rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`familiar_streak` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`review_count` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'knowledge_review_states' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`knowledge_id`)); END IF;
END$$

CREATE TRIGGER `zl_knowledge_review_states_upd` BEFORE UPDATE ON `knowledge_review_states` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (NEW.`last_rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`familiar_streak` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`review_count` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'knowledge_review_states' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`knowledge_id`)); END IF;
END$$

CREATE TRIGGER `zl_knowledge_review_states_del` BEFORE DELETE ON `knowledge_review_states` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_knowledge_review_logs_ins` BEFORE INSERT ON `knowledge_review_logs` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`interval_seconds` BETWEEN 1 AND 2147483647) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_knowledge_review_logs_upd` BEFORE UPDATE ON `knowledge_review_logs` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`interval_seconds` BETWEEN 1 AND 2147483647) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_knowledge_review_logs_del` BEFORE DELETE ON `knowledge_review_logs` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_attachments_ins` BEFORE INSERT ON `attachments` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`kind` IN ('image', 'audio')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`mime`) <= 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`byte_size` > 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`file_name` IS NULL OR CHAR_LENGTH(NEW.`file_name`) <= 255) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'attachments' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_attachments_upd` BEFORE UPDATE ON `attachments` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`kind` IN ('image', 'audio')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`mime`) <= 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`byte_size` > 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`file_name` IS NULL OR CHAR_LENGTH(NEW.`file_name`) <= 255) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'attachments' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_attachments_del` BEFORE DELETE ON `attachments` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_offline_packs_ins` BEFORE INSERT ON `offline_packs` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`filter` IS NULL THEN SET NEW.`filter` = '{}'; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`filter` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`name`) BETWEEN 1 AND 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`question_count` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'offline_packs' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_offline_packs_upd` BEFORE UPDATE ON `offline_packs` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`filter` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`name`) BETWEEN 1 AND 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`question_count` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'offline_packs' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_offline_packs_del` BEFORE DELETE ON `offline_packs` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_study_plans_ins` BEFORE INSERT ON `study_plans` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`notes` IS NULL THEN SET NEW.`notes` = ''; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`notes` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`name`)) BETWEEN 1 AND 60) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`target_role`) <= 60) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`target_date` IS NULL OR NEW.`target_date` REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`daily_goal` BETWEEN 1 AND 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`notes`) <= 2000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('active', 'archived')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'study_plans' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_study_plans_upd` BEFORE UPDATE ON `study_plans` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`notes` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`name`)) BETWEEN 1 AND 60) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`target_role`) <= 60) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`target_date` IS NULL OR NEW.`target_date` REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`daily_goal` BETWEEN 1 AND 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`notes`) <= 2000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('active', 'archived')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'study_plans' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_study_plans_del` BEFORE DELETE ON `study_plans` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_study_plan_topics_ins` BEFORE INSERT ON `study_plan_topics` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_study_plan_topics_upd` BEFORE UPDATE ON `study_plan_topics` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_study_plan_topics_del` BEFORE DELETE ON `study_plan_topics` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_ai_drafts_ins` BEFORE INSERT ON `ai_drafts` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`kind` IN ('split', 'classify', 'followup')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('pending', 'accepted', 'discarded')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`title`) BETWEEN 1 AND 200) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`model`) <= 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'ai_drafts' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_ai_drafts_upd` BEFORE UPDATE ON `ai_drafts` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`kind` IN ('split', 'classify', 'followup')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('pending', 'accepted', 'discarded')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`title`) BETWEEN 1 AND 200) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`model`) <= 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'ai_drafts' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_ai_drafts_del` BEFORE DELETE ON `ai_drafts` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_interview_sessions_ins` BEFORE INSERT ON `interview_sessions` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`title`) BETWEEN 1 AND 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`mode` IN ('voice', 'text')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`seconds_per_question` IS NULL OR NEW.`seconds_per_question` BETWEEN 30 AND 1800) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('active', 'completed', 'abandoned')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'interview_sessions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_interview_sessions_upd` BEFORE UPDATE ON `interview_sessions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`title`) BETWEEN 1 AND 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`mode` IN ('voice', 'text')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`seconds_per_question` IS NULL OR NEW.`seconds_per_question` BETWEEN 30 AND 1800) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('active', 'completed', 'abandoned')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'interview_sessions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_interview_sessions_del` BEFORE DELETE ON `interview_sessions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_interview_answers_ins` BEFORE INSERT ON `interview_answers` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`transcript` IS NULL THEN SET NEW.`transcript` = ''; END IF;
  IF NEW.`followups` IS NULL THEN SET NEW.`followups` = '[]'; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`transcript` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`followups` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`status` IN ('pending', 'answered', 'skipped')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`transcript`) <= 20000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`duration_ms` IS NULL OR NEW.`duration_ms` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NEW.audio_attachment_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM attachments WHERE id = NEW.audio_attachment_id AND owner_id = NEW.owner_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FOREIGN KEY constraint failed'; END IF;
END$$

CREATE TRIGGER `zl_interview_answers_upd` BEFORE UPDATE ON `interview_answers` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`transcript` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`followups` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`status` IN ('pending', 'answered', 'skipped')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`transcript`) <= 20000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`duration_ms` IS NULL OR NEW.`duration_ms` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NEW.audio_attachment_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM attachments WHERE id = NEW.audio_attachment_id AND owner_id = NEW.owner_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FOREIGN KEY constraint failed'; END IF;
END$$

CREATE TRIGGER `zl_interview_answers_del` BEFORE DELETE ON `interview_answers` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_banks_ins` BEFORE INSERT ON `banks` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`description` IS NULL THEN SET NEW.`description` = ''; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`description` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`name`)) BETWEEN 1 AND 60) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`description`) <= 1000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`share_token` IS NULL OR CHAR_LENGTH(NEW.`share_token`) BETWEEN 16 AND 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`invite_token` IS NULL OR CHAR_LENGTH(NEW.`invite_token`) BETWEEN 16 AND 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`category`) <= 20) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'banks' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_banks_upd` BEFORE UPDATE ON `banks` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL THEN
    IF NOT (NEW.owner_id <=> OLD.owner_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
    -- An editor may touch the bank's timestamp when adding or editing a question.
    IF OLD.owner_id <> @zl_owner AND (
      NOT EXISTS (SELECT 1 FROM bank_members WHERE bank_id = OLD.id AND user_id = @zl_owner AND role = 'editor')
      OR NOT (NEW.id <=> OLD.id AND NEW.name <=> OLD.name AND NEW.description <=> OLD.description
        AND NEW.share_token <=> OLD.share_token AND NEW.invite_token <=> OLD.invite_token
        AND NEW.created_at <=> OLD.created_at AND NEW.version <=> OLD.version
        AND NEW.official <=> OLD.official AND NEW.category <=> OLD.category)
    ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
    IF NOT (NEW.official <=> OLD.official AND NEW.category <=> OLD.category)
      AND NOT EXISTS (SELECT 1 FROM system_administrators WHERE user_id = @zl_owner)
    THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`description` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`name`)) BETWEEN 1 AND 60) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`description`) <= 1000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`share_token` IS NULL OR CHAR_LENGTH(NEW.`share_token`) BETWEEN 16 AND 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`invite_token` IS NULL OR CHAR_LENGTH(NEW.`invite_token`) BETWEEN 16 AND 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`category`) <= 20) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'banks' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_banks_del` BEFORE DELETE ON `banks` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_bank_members_ins` BEFORE INSERT ON `bank_members` FOR EACH ROW
BEGIN
  IF NOT (NEW.`role` IN ('owner', 'editor', 'viewer')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_bank_members_upd` BEFORE UPDATE ON `bank_members` FOR EACH ROW
BEGIN
  IF NOT (NEW.`role` IN ('owner', 'editor', 'viewer')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_bank_questions_ins` BEFORE INSERT ON `bank_questions` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`key_points_md` IS NULL THEN SET NEW.`key_points_md` = ''; END IF;
  IF NEW.`pitfalls_md` IS NULL THEN SET NEW.`pitfalls_md` = ''; END IF;
  IF NEW.`difficulty` IS NULL THEN SET NEW.`difficulty` = 'medium'; END IF;
  IF NEW.`tag_names` IS NULL THEN SET NEW.`tag_names` = '[]'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`key_points_md` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`pitfalls_md` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`difficulty` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`tag_names` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`prompt`)) BETWEEN 1 AND 10000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`key_points_md`) <= 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`answer_md`)) BETWEEN 1 AND 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`pitfalls_md`) <= 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`difficulty` IN ('easy', 'medium', 'hard')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`topic_name`) <= 50) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`type` IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'bank_questions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_bank_questions_upd` BEFORE UPDATE ON `bank_questions` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`key_points_md` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`pitfalls_md` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`difficulty` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`tag_names` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`prompt`)) BETWEEN 1 AND 10000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`key_points_md`) <= 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(trim(NEW.`answer_md`)) BETWEEN 1 AND 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`pitfalls_md`) <= 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`difficulty` IN ('easy', 'medium', 'hard')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`topic_name`) <= 50) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`type` IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'bank_questions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_bank_subscriptions_ins` BEFORE INSERT ON `bank_subscriptions` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
END$$

CREATE TRIGGER `zl_bank_subscriptions_upd` BEFORE UPDATE ON `bank_subscriptions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
END$$

CREATE TRIGGER `zl_bank_subscriptions_del` BEFORE DELETE ON `bank_subscriptions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_exams_ins` BEFORE INSERT ON `exams` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF NEW.`config` IS NULL THEN SET NEW.`config` = '{}'; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`config` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`title`) BETWEEN 1 AND 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`duration_seconds` IS NULL OR NEW.`duration_seconds` BETWEEN 60 AND 21600) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('active', 'submitted')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`elapsed_ms` IS NULL OR NEW.`elapsed_ms` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'exams' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_exams_upd` BEFORE UPDATE ON `exams` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NEW.`config` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`title`) BETWEEN 1 AND 100) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`duration_seconds` IS NULL OR NEW.`duration_seconds` BETWEEN 60 AND 21600) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('active', 'submitted')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`elapsed_ms` IS NULL OR NEW.`elapsed_ms` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'exams' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_exams_del` BEFORE DELETE ON `exams` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_exam_items_ins` BEFORE INSERT ON `exam_items` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`score` IS NULL OR (NEW.`score` >= 0 AND NEW.`score` <= 1)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`self_rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_exam_items_upd` BEFORE UPDATE ON `exam_items` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`score` IS NULL OR (NEW.`score` >= 0 AND NEW.`score` <= 1)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`self_rating` IN ('again', 'hard', 'good')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_exam_items_del` BEFORE DELETE ON `exam_items` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_wrong_book_ins` BEFORE INSERT ON `wrong_book` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (NEW.`wrong_count` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`correct_streak` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`last_source` IN ('practice', 'exam')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_wrong_book_upd` BEFORE UPDATE ON `wrong_book` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (NEW.`wrong_count` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`correct_streak` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`last_source` IN ('practice', 'exam')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_wrong_book_del` BEFORE DELETE ON `wrong_book` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_ai_usage_ins` BEFORE INSERT ON `ai_usage` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`kind` IN ('grade', 'draft')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_ai_usage_upd` BEFORE UPDATE ON `ai_usage` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`kind` IN ('grade', 'draft')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_ai_usage_del` BEFORE DELETE ON `ai_usage` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_ai_coding_submissions_ins` BEFORE INSERT ON `ai_coding_submissions` FOR EACH ROW
BEGIN
  IF NEW.`trials` IS NULL THEN SET NEW.`trials` = '[]'; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`trials` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`mode` IN ('prompt','artifact')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`content`) BETWEEN 1 AND 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`planned_trials` BETWEEN 1 AND 5) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('queued','running','completed','infra_failed','cancelled')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'ai_coding_submissions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_ai_coding_submissions_upd` BEFORE UPDATE ON `ai_coding_submissions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`trials` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`mode` IN ('prompt','artifact')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`content`) BETWEEN 1 AND 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`planned_trials` BETWEEN 1 AND 5) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('queued','running','completed','infra_failed','cancelled')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'ai_coding_submissions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_ai_coding_submissions_del` BEFORE DELETE ON `ai_coding_submissions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_system_administrators_ins` BEFORE INSERT ON `system_administrators` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_system_administrators_upd` BEFORE UPDATE ON `system_administrators` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_system_administrators_del` BEFORE DELETE ON `system_administrators` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_system_settings_ins` BEFORE INSERT ON `system_settings` FOR EACH ROW
BEGIN
  IF NEW.`deployment_mode` IS NULL THEN SET NEW.`deployment_mode` = 'private'; END IF;
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`deployment_mode` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`id`=1) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`deployment_mode` IN ('private','public')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_system_settings_upd` BEFORE UPDATE ON `system_settings` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`deployment_mode` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`id`=1) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`deployment_mode` IN ('private','public')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_system_settings_del` BEFORE DELETE ON `system_settings` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_ai_model_settings_ins` BEFORE INSERT ON `ai_model_settings` FOR EACH ROW
BEGIN
  IF NEW.`source` IS NULL THEN SET NEW.`source` = 'personal'; END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`source` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`source` IN ('personal','system')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`provider` IN ('anthropic','openai','openai-compatible','openai-responses','gemini')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_ai_model_settings_upd` BEFORE UPDATE ON `ai_model_settings` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`source` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`source` IN ('personal','system')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`provider` IN ('anthropic','openai','openai-compatible','openai-responses','gemini')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_ai_model_settings_del` BEFORE DELETE ON `ai_model_settings` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_ai_access_requests_ins` BEFORE INSERT ON `ai_access_requests` FOR EACH ROW
BEGIN
  IF NEW.`review_note` IS NULL THEN SET NEW.`review_note` = ''; END IF;
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`review_note` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`status` IN ('pending','approved','rejected')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_ai_access_requests_upd` BEFORE UPDATE ON `ai_access_requests` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`review_note` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`status` IN ('pending','approved','rejected')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_ai_access_requests_del` BEFORE DELETE ON `ai_access_requests` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_activity_days_ins` BEFORE INSERT ON `activity_days` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`day`) = 10) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`count` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_activity_days_upd` BEFORE UPDATE ON `activity_days` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`day`) = 10) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`count` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_activity_days_del` BEFORE DELETE ON `activity_days` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_push_subscriptions_ins` BEFORE INSERT ON `push_subscriptions` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  SET NEW.`endpoint_hash` = SHA2(NEW.endpoint, 256);
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`endpoint`) <= 1000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`user_agent`) <= 300) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_push_subscriptions_upd` BEFORE UPDATE ON `push_subscriptions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  SET NEW.`endpoint_hash` = SHA2(NEW.endpoint, 256);
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`endpoint`) <= 1000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`user_agent`) <= 300) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_push_subscriptions_del` BEFORE DELETE ON `push_subscriptions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_code_submissions_ins` BEFORE INSERT ON `code_submissions` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`language`) BETWEEN 1 AND 20) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`code`) <= 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`verdict` IN ('AC', 'WA', 'CE', 'RE', 'TLE', 'OLE')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`passed` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`total` > 0 AND NEW.`passed` <= NEW.`total`) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`attempt` >= 1) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`judged_by` IN ('server', 'browser')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NEW.session_item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM practice_session_items WHERE id = NEW.session_item_id AND owner_id = NEW.owner_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FOREIGN KEY constraint failed'; END IF;
  IF @zl_return_table = 'code_submissions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_code_submissions_upd` BEFORE UPDATE ON `code_submissions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`language`) BETWEEN 1 AND 20) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`code`) <= 100000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`verdict` IN ('AC', 'WA', 'CE', 'RE', 'TLE', 'OLE')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`passed` >= 0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`total` > 0 AND NEW.`passed` <= NEW.`total`) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`attempt` >= 1) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`judged_by` IN ('server', 'browser')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NEW.session_item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM practice_session_items WHERE id = NEW.session_item_id AND owner_id = NEW.owner_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FOREIGN KEY constraint failed'; END IF;
  IF @zl_return_table = 'code_submissions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_code_submissions_del` BEFORE DELETE ON `code_submissions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_question_notes_ins` BEFORE INSERT ON `question_notes` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`body_md`) <= 20000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_question_notes_upd` BEFORE UPDATE ON `question_notes` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`body_md`) <= 20000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_question_notes_del` BEFORE DELETE ON `question_notes` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_rest_days_ins` BEFORE INSERT ON `rest_days` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (NEW.`day` REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_rest_days_upd` BEFORE UPDATE ON `rest_days` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (NEW.`day` REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_rest_days_del` BEFORE DELETE ON `rest_days` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_share_cards_ins` BEFORE INSERT ON `share_cards` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`token`) BETWEEN 16 AND 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`kind` IN ('weekly', 'practice', 'exam')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`ref_id`) BETWEEN 1 AND 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_share_cards_upd` BEFORE UPDATE ON `share_cards` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`token`) BETWEEN 16 AND 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`kind` IN ('weekly', 'practice', 'exam')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`ref_id`) BETWEEN 1 AND 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_share_cards_del` BEFORE DELETE ON `share_cards` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_point_ledger_ins` BEFORE INSERT ON `point_ledger` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`delta` <> 0 AND NEW.`delta` BETWEEN -10000 AND 10000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`reason`) BETWEEN 1 AND 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`ref` IS NULL OR CHAR_LENGTH(NEW.`ref`) <= 80) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_point_ledger_upd` BEFORE UPDATE ON `point_ledger` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (NEW.`delta` <> 0 AND NEW.`delta` BETWEEN -10000 AND 10000) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`reason`) BETWEEN 1 AND 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`ref` IS NULL OR CHAR_LENGTH(NEW.`ref`) <= 80) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_point_ledger_del` BEFORE DELETE ON `point_ledger` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_reward_unlocks_ins` BEFORE INSERT ON `reward_unlocks` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`item`) BETWEEN 1 AND 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_reward_unlocks_upd` BEFORE UPDATE ON `reward_unlocks` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`item`) BETWEEN 1 AND 40) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_reward_unlocks_del` BEFORE DELETE ON `reward_unlocks` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_bank_contributions_ins` BEFORE INSERT ON `bank_contributions` FOR EACH ROW
BEGIN
  IF NEW.`id` IS NULL OR NEW.`id` = '' THEN SET NEW.`id` = LOWER(UUID()); END IF;
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  SET NEW.`current_question_id` = CASE WHEN NEW.status IN ('pending', 'approved') THEN NEW.question_id END;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`note`) <= 500) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('pending', 'approved', 'rejected', 'withdrawn')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`review_note`) <= 500) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'bank_contributions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_bank_contributions_upd` BEFORE UPDATE ON `bank_contributions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  SET NEW.`current_question_id` = CASE WHEN NEW.status IN ('pending', 'approved') THEN NEW.question_id END;
  IF NEW.`id` IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'not_null'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`note`) <= 500) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`status` IN ('pending', 'approved', 'rejected', 'withdrawn')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`review_note`) <= 500) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'bank_contributions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

CREATE TRIGGER `zl_bank_contributions_del` BEFORE DELETE ON `bank_contributions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

DELIMITER ;
