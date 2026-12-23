-- Mirrors db/migrations/postgres/0043_trash.sql.
ALTER TABLE questions ADD COLUMN deleted_at TIMESTAMP CHECK (deleted_at IS NULL OR archived_at IS NOT NULL);
ALTER TABLE knowledge_items ADD COLUMN deleted_at TIMESTAMP CHECK (deleted_at IS NULL OR archived_at IS NOT NULL);
CREATE INDEX questions_owner_deleted_idx ON questions (owner_id, deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX knowledge_items_owner_deleted_idx ON knowledge_items (owner_id, deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE dismissed_bank_questions (
  owner_id         UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  bank_question_id UUID NOT NULL REFERENCES bank_questions (id) ON DELETE CASCADE,
  created_at       TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (owner_id, bank_question_id)
);
CREATE INDEX dismissed_bank_questions_question_idx ON dismissed_bank_questions (bank_question_id);
CREATE TRIGGER dismissed_bank_questions_owner_ins BEFORE INSERT ON dismissed_bank_questions
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: dismissed_bank_questions'); END;
CREATE TRIGGER dismissed_bank_questions_owner_upd BEFORE UPDATE ON dismissed_bank_questions
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: dismissed_bank_questions'); END;
CREATE TRIGGER dismissed_bank_questions_owner_del BEFORE DELETE ON dismissed_bank_questions
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: dismissed_bank_questions'); END;
