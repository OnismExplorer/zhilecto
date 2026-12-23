-- Mirrors db/migrations/postgres/0045_duplicates.sql.
CREATE TABLE IF NOT EXISTS `distinct_questions` (
  `owner_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `question_a` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `question_b` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`question_a`, `question_b`),
  KEY `distinct_questions_owner_idx` (`owner_id`),
  KEY `distinct_questions_b_idx` (`question_b`),
  FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`question_a`) REFERENCES `questions` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`question_b`) REFERENCES `questions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

DELIMITER $$
CREATE TRIGGER `zl_distinct_questions_ins` BEFORE INSERT ON `distinct_questions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF (SELECT count(*) FROM questions WHERE id IN (NEW.question_a, NEW.question_b) AND owner_id = NEW.owner_id) <> 2 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_distinct_questions_upd` BEFORE UPDATE ON `distinct_questions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$

CREATE TRIGGER `zl_distinct_questions_del` BEFORE DELETE ON `distinct_questions` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
END$$
DELIMITER ;
