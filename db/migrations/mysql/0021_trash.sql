-- Mirrors db/migrations/postgres/0043_trash.sql (deleted implies archived: kept by the application).
ALTER TABLE `questions` ADD COLUMN `deleted_at` DATETIME(3), ADD KEY `questions_owner_deleted_idx` (`owner_id`, `deleted_at`);
ALTER TABLE `knowledge_items` ADD COLUMN `deleted_at` DATETIME(3), ADD KEY `knowledge_items_owner_deleted_idx` (`owner_id`, `deleted_at`);

CREATE TABLE IF NOT EXISTS `dismissed_bank_questions` (
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `bank_question_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`owner_id`, `bank_question_id`),
  KEY `dismissed_bank_questions_question_idx` (`bank_question_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`bank_question_id`) REFERENCES `bank_questions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

DELIMITER $$
CREATE TRIGGER `zl_dismissed_bank_questions_ins` BEFORE INSERT ON `dismissed_bank_questions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_dismissed_bank_questions_upd` BEFORE UPDATE ON `dismissed_bank_questions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_dismissed_bank_questions_del` BEFORE DELETE ON `dismissed_bank_questions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$
DELIMITER ;
