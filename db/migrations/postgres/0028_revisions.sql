-- Earlier versions of questions and knowledge items (题目 / 知识点 → 历史版本). Each row is the
-- content as it was before an edit replaced it. Edits within ten minutes of the previous change
-- count as one session and keep only the state before it. At most 50 per item; removed with it.
CREATE TABLE question_revisions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  question_id uuid NOT NULL,
  version     integer NOT NULL,
  snapshot    jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX question_revisions_item_idx ON question_revisions (question_id, created_at DESC);

CREATE TABLE knowledge_revisions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  knowledge_id uuid NOT NULL,
  version      integer NOT NULL,
  snapshot     jsonb NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, knowledge_id) REFERENCES knowledge_items (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX knowledge_revisions_item_idx ON knowledge_revisions (knowledge_id, created_at DESC);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['question_revisions', 'knowledge_revisions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_isolation ON %I USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, DELETE ON %I TO zhilecto_app', t);
  END LOOP;
END $$;
