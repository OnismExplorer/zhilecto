-- 保留主分支已部署的 ai_usage 及其历史记录，扩展为草稿与评分共用的预占账本。
ALTER TABLE ai_usage DROP CONSTRAINT ai_usage_kind_check;
ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_kind_check CHECK (kind IN ('grade', 'draft'));
-- 迁移所有者也受 FORCE RLS 限制；在本迁移事务内临时恢复所有者访问，回填所有账号。
ALTER TABLE ai_drafts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_usage NO FORCE ROW LEVEL SECURITY;
INSERT INTO ai_usage (id, owner_id, kind, created_at)
  SELECT id, owner_id, 'draft', created_at FROM ai_drafts ON CONFLICT (id) DO NOTHING;
ALTER TABLE ai_drafts FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_usage FORCE ROW LEVEL SECURITY;
