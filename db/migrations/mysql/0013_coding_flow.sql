-- Mirrors db/migrations/postgres/0035_coding_flow.sql: the question type triggers accept 排序题
-- (ordering) and 代码输出题 (output); exam items keep how a coding answer was judged.
ALTER TABLE `exam_items` ADD COLUMN `judge_result` JSON;

DROP TRIGGER IF EXISTS `zl_questions_ins`;
DROP TRIGGER IF EXISTS `zl_questions_upd`;
DROP TRIGGER IF EXISTS `zl_bank_questions_ins`;
DROP TRIGGER IF EXISTS `zl_bank_questions_upd`;

DELIMITER $$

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
  IF NOT (NEW.`type` IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding', 'ordering', 'output')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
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
  IF NOT (NEW.`type` IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding', 'ordering', 'output')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`title`)<=200) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NEW.topic_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM topics WHERE id = NEW.topic_id AND owner_id = NEW.owner_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FOREIGN KEY constraint failed'; END IF;
  IF @zl_return_table = 'questions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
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
  IF NOT (NEW.`type` IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding', 'ordering', 'output')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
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
  IF NOT (NEW.`type` IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding', 'ordering', 'output')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF @zl_return_table = 'bank_questions' THEN SET @zl_return_keys = JSON_ARRAY_APPEND(COALESCE(@zl_return_keys, '[]'), '$', JSON_ARRAY(NEW.`id`)); END IF;
END$$

DELIMITER ;
