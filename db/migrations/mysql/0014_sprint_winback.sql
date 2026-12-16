-- Mirrors db/migrations/postgres/0036_sprint_winback.sql (the stage is kept in range by the app;
-- the date's length by the column type).
ALTER TABLE `profiles`
  ADD COLUMN `winback_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN `winback_stage` INT NOT NULL DEFAULT 0,
  ADD COLUMN `winback_for` VARCHAR(10);
