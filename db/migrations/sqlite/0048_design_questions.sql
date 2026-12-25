-- Mirrors db/migrations/postgres/0052_design_questions.sql.
-- SQLite cannot alter a CHECK constraint: the type column is replaced (its index first), as in
-- 0032_coding_flow.sql.
DROP INDEX questions_owner_type_idx;
ALTER TABLE questions ADD COLUMN type_next TEXT NOT NULL DEFAULT 'essay'
  CHECK (type_next IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding', 'ordering', 'output', 'design'));
UPDATE questions SET type_next = type;
ALTER TABLE questions DROP COLUMN type;
ALTER TABLE questions RENAME COLUMN type_next TO type;
CREATE INDEX questions_owner_type_idx ON questions (owner_id, type);

ALTER TABLE bank_questions ADD COLUMN type_next TEXT NOT NULL DEFAULT 'essay'
  CHECK (type_next IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding', 'ordering', 'output', 'design'));
UPDATE bank_questions SET type_next = type;
ALTER TABLE bank_questions DROP COLUMN type;
ALTER TABLE bank_questions RENAME COLUMN type_next TO type;
