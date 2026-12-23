-- 回收站: a deleted question or knowledge item keeps everything for 30 days (src/features/trash).
-- It is archived as well, so every list, queue and count that leaves archived items out leaves it
-- out too; archived_at = deleted_at marks one that was in use before, which is put back into use.
ALTER TABLE questions
  ADD COLUMN deleted_at timestamptz,
  ADD CONSTRAINT questions_deleted_archived CHECK (deleted_at IS NULL OR archived_at IS NOT NULL);
ALTER TABLE knowledge_items
  ADD COLUMN deleted_at timestamptz,
  ADD CONSTRAINT knowledge_items_deleted_archived CHECK (deleted_at IS NULL OR archived_at IS NOT NULL);
CREATE INDEX questions_owner_deleted_idx ON questions (owner_id, deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX knowledge_items_owner_deleted_idx ON knowledge_items (owner_id, deleted_at) WHERE deleted_at IS NOT NULL;

-- Bank questions whose copy the subscriber deleted for good: syncing does not bring them back.
CREATE TABLE dismissed_bank_questions (
  owner_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  bank_question_id uuid NOT NULL REFERENCES bank_questions (id) ON DELETE CASCADE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, bank_question_id)
);
CREATE INDEX dismissed_bank_questions_question_idx ON dismissed_bank_questions (bank_question_id);
ALTER TABLE dismissed_bank_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE dismissed_bank_questions FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON dismissed_bank_questions
  USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id());
GRANT SELECT, INSERT, DELETE ON dismissed_bank_questions TO zhilecto_app;
