-- Mirrors db/migrations/postgres/0048_submission_time.sql.
ALTER TABLE `code_submissions` ADD COLUMN `spent_ms` INT CHECK (`spent_ms` >= 0), ADD INDEX `code_submissions_recent_idx` (`owner_id`, `created_at` DESC);
