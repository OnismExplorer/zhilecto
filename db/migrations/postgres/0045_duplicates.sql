-- 重复题检查: pairs of questions the owner has said are not duplicates (question_a < question_b).
CREATE TABLE distinct_questions (
  owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  question_a uuid NOT NULL,
  question_b uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (question_a, question_b),
  FOREIGN KEY (owner_id, question_a) REFERENCES questions (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, question_b) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX distinct_questions_owner_idx ON distinct_questions (owner_id);
CREATE INDEX distinct_questions_b_idx ON distinct_questions (question_b);
ALTER TABLE distinct_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE distinct_questions FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON distinct_questions
  USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id());
GRANT SELECT, INSERT, DELETE ON distinct_questions TO zhilecto_app;
