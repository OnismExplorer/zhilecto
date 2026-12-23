-- Mirrors db/migrations/postgres/0045_duplicates.sql.
CREATE TABLE distinct_questions (
  owner_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  question_a UUID NOT NULL,
  question_b UUID NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (question_a, question_b),
  FOREIGN KEY (owner_id, question_a) REFERENCES questions (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, question_b) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX distinct_questions_owner_idx ON distinct_questions (owner_id);
CREATE INDEX distinct_questions_b_idx ON distinct_questions (question_b);
CREATE TRIGGER distinct_questions_owner_ins BEFORE INSERT ON distinct_questions
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: distinct_questions'); END;
CREATE TRIGGER distinct_questions_owner_upd BEFORE UPDATE ON distinct_questions
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: distinct_questions'); END;
CREATE TRIGGER distinct_questions_owner_del BEFORE DELETE ON distinct_questions
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: distinct_questions'); END;
