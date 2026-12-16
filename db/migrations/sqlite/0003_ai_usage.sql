-- Mirrors db/migrations/postgres/0005_ai_usage.sql.
CREATE TABLE ai_usage (
  id         UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('grade')),
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX ai_usage_owner_created_idx ON ai_usage (owner_id, created_at DESC);

CREATE TRIGGER ai_usage_owner_ins BEFORE INSERT ON ai_usage
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: ai_usage'); END;
CREATE TRIGGER ai_usage_owner_upd BEFORE UPDATE ON ai_usage
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: ai_usage'); END;
CREATE TRIGGER ai_usage_owner_del BEFORE DELETE ON ai_usage
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: ai_usage'); END;
