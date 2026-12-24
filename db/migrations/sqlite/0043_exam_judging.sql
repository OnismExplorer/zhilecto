-- Mirrors db/migrations/postgres/0047_exam_judging.sql.
ALTER TABLE exams ADD COLUMN judging JSON;
ALTER TABLE exams ADD COLUMN judging_seen_at TIMESTAMP;
