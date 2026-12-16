-- Mirrors db/migrations/postgres/0015_study_tools.sql.

ALTER TABLE topics ADD COLUMN parent_id UUID REFERENCES topics (id) ON DELETE SET NULL;
CREATE INDEX topics_parent_idx ON topics (owner_id, parent_id) WHERE parent_id IS NOT NULL;

CREATE TRIGGER topics_parent_owner BEFORE INSERT ON topics
WHEN NEW.parent_id IS NOT NULL AND (NEW.parent_id = NEW.id OR NOT EXISTS (SELECT 1 FROM topics WHERE id = NEW.parent_id AND owner_id = NEW.owner_id))
BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: parent topic of another owner'); END;
CREATE TRIGGER topics_parent_owner_upd BEFORE UPDATE OF parent_id, owner_id ON topics
WHEN NEW.parent_id IS NOT NULL AND (NEW.parent_id = NEW.id OR NOT EXISTS (SELECT 1 FROM topics WHERE id = NEW.parent_id AND owner_id = NEW.owner_id))
BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: parent topic of another owner'); END;

CREATE TABLE question_notes (
  owner_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  question_id UUID NOT NULL PRIMARY KEY,
  body_md     TEXT NOT NULL CHECK (length(body_md) <= 20000),
  created_at  TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX question_notes_owner_idx ON question_notes (owner_id, updated_at DESC);

CREATE TRIGGER question_notes_owner_ins BEFORE INSERT ON question_notes
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: question_notes'); END;
CREATE TRIGGER question_notes_owner_upd BEFORE UPDATE ON question_notes
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: question_notes'); END;
CREATE TRIGGER question_notes_owner_del BEFORE DELETE ON question_notes
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: question_notes'); END;

ALTER TABLE profiles ADD COLUMN practice_presets JSON NOT NULL DEFAULT '[]';

ALTER TABLE practice_session_items ADD COLUMN ai_review JSON;
