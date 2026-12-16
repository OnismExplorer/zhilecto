-- Mirrors db/migrations/postgres/0028_revisions.sql.
CREATE TABLE question_revisions (
  id          UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  question_id UUID NOT NULL,
  version     INTEGER NOT NULL,
  snapshot    JSON NOT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX question_revisions_item_idx ON question_revisions (question_id, created_at DESC);

CREATE TABLE knowledge_revisions (
  id           UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  knowledge_id UUID NOT NULL,
  version      INTEGER NOT NULL,
  snapshot     JSON NOT NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id, knowledge_id) REFERENCES knowledge_items (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX knowledge_revisions_item_idx ON knowledge_revisions (knowledge_id, created_at DESC);

CREATE TRIGGER question_revisions_owner_ins BEFORE INSERT ON question_revisions
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: question_revisions'); END;
CREATE TRIGGER question_revisions_owner_upd BEFORE UPDATE ON question_revisions
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: question_revisions'); END;
CREATE TRIGGER question_revisions_owner_del BEFORE DELETE ON question_revisions
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: question_revisions'); END;

CREATE TRIGGER knowledge_revisions_owner_ins BEFORE INSERT ON knowledge_revisions
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_revisions'); END;
CREATE TRIGGER knowledge_revisions_owner_upd BEFORE UPDATE ON knowledge_revisions
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_revisions'); END;
CREATE TRIGGER knowledge_revisions_owner_del BEFORE DELETE ON knowledge_revisions
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_revisions'); END;
