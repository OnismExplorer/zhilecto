-- Mirrors db/migrations/postgres/0041_weekly_notices.sql (lengths kept by the column types).
ALTER TABLE `profiles`
  ADD COLUMN `group_digest_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN `group_digest_week` VARCHAR(10),
  ADD COLUMN `challenge_reminder_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN `challenge_reminded` VARCHAR(20);
