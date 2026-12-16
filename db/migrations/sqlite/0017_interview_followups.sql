-- Mirrors db/migrations/postgres/0020_interview_followups.sql.
ALTER TABLE interview_sessions ADD COLUMN ai_followups BOOLEAN NOT NULL DEFAULT 0;
ALTER TABLE interview_answers ADD COLUMN followups JSON NOT NULL DEFAULT '[]';
ALTER TABLE interview_answers ADD COLUMN ai_feedback JSON;
