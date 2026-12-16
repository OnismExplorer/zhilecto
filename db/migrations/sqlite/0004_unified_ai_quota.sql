-- SQLite 不支持修改 CHECK；重建表并保留主分支已有评分记录。
ALTER TABLE ai_usage RENAME TO ai_usage_old;
CREATE TABLE ai_usage (
  id UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('grade', 'draft')),
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO ai_usage SELECT id, owner_id, kind, created_at FROM ai_usage_old;
INSERT INTO ai_usage (id, owner_id, kind, created_at)
  SELECT id, owner_id, 'draft', created_at FROM ai_drafts WHERE 1=1 ON CONFLICT (id) DO NOTHING;
DROP TABLE ai_usage_old;
CREATE INDEX ai_usage_owner_created_idx ON ai_usage(owner_id, created_at DESC);
CREATE TRIGGER ai_usage_owner_ins BEFORE INSERT ON ai_usage
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: ai_usage'); END;
CREATE TRIGGER ai_usage_owner_upd BEFORE UPDATE ON ai_usage
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: ai_usage'); END;
CREATE TRIGGER ai_usage_owner_del BEFORE DELETE ON ai_usage
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: ai_usage'); END;
