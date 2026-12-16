-- Mirrors db/migrations/postgres/0034_glass_garden_tours.sql (lengths are bounded by the column types).
ALTER TABLE `profiles`
  ADD COLUMN `glass_skin` VARCHAR(40) NOT NULL DEFAULT '',
  ADD COLUMN `plant_kind` VARCHAR(40) NOT NULL DEFAULT '',
  ADD COLUMN `tours_seen` VARCHAR(400) NOT NULL DEFAULT '';

-- Share card kinds: 学习回顾 (recap, missing here until now) and 拾光花园 (garden).
DROP TRIGGER IF EXISTS `zl_share_cards_ins`;
DROP TRIGGER IF EXISTS `zl_share_cards_upd`;

DELIMITER $$

CREATE TRIGGER `zl_share_cards_ins` BEFORE INSERT ON `share_cards` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`token`) BETWEEN 16 AND 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`kind` IN ('weekly', 'practice', 'exam', 'recap', 'garden')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`ref_id`) BETWEEN 1 AND 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

CREATE TRIGGER `zl_share_cards_upd` BEFORE UPDATE ON `share_cards` FOR EACH ROW
BEGIN
  IF @zl_owner IS NOT NULL AND (NOT (OLD.owner_id <=> @zl_owner) OR NOT (NEW.owner_id <=> @zl_owner)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'owner_isolation'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`token`) BETWEEN 16 AND 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (NEW.`kind` IN ('weekly', 'practice', 'exam', 'recap', 'garden')) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
  IF NOT (CHAR_LENGTH(NEW.`ref_id`) BETWEEN 1 AND 64) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'check_constraint'; END IF;
END$$

DELIMITER ;

UPDATE `profiles` SET `tours_seen` = '*';
