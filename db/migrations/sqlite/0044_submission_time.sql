-- Mirrors db/migrations/postgres/0048_submission_time.sql.
ALTER TABLE code_submissions ADD COLUMN spent_ms INTEGER CHECK (spent_ms >= 0);
CREATE INDEX code_submissions_recent_idx ON code_submissions (owner_id, created_at DESC);
