-- Mirrors db/migrations/postgres/0040_interview_retro.sql (values are kept by the application).
ALTER TABLE `study_plans`
  ADD COLUMN `review_outcome` VARCHAR(10),
  ADD COLUMN `review_note` VARCHAR(1000) NOT NULL DEFAULT '',
  ADD COLUMN `reviewed_at` DATETIME(3);
