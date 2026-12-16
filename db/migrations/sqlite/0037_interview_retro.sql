-- Mirrors db/migrations/postgres/0040_interview_retro.sql.
ALTER TABLE study_plans ADD COLUMN review_outcome TEXT CHECK (review_outcome IS NULL OR review_outcome IN ('passed', 'waiting', 'failed', 'private', 'skipped'));
ALTER TABLE study_plans ADD COLUMN review_note TEXT NOT NULL DEFAULT '' CHECK (length(review_note) <= 1000);
ALTER TABLE study_plans ADD COLUMN reviewed_at TIMESTAMP;
