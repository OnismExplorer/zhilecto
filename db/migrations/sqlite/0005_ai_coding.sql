CREATE TABLE ai_coding_submissions (
  id UUID PRIMARY KEY NOT NULL,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id UUID NOT NULL,
  request_id UUID NOT NULL,
  input_hash TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('prompt','artifact')),
  content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 100000),
  planned_trials INTEGER NOT NULL CHECK(planned_trials BETWEEN 1 AND 5),
  snapshot JSON NOT NULL,
  trials JSON NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','infra_failed','cancelled')),
  error TEXT,
  lease_token UUID,
  lease_until TIMESTAMP,
  created_at TIMESTAMP NOT NULL,
  updated_at TIMESTAMP NOT NULL,
  UNIQUE(owner_id,request_id),
  FOREIGN KEY(owner_id,question_id) REFERENCES questions(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX ai_coding_queue ON ai_coding_submissions(owner_id,status,created_at);
CREATE TRIGGER ai_coding_owner_ins BEFORE INSERT ON ai_coding_submissions
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT,'owner_isolation: ai_coding_submissions'); END;
CREATE TRIGGER ai_coding_owner_upd BEFORE UPDATE ON ai_coding_submissions
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT,'owner_isolation: ai_coding_submissions'); END;
CREATE TRIGGER ai_coding_owner_del BEFORE DELETE ON ai_coding_submissions
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT,'owner_isolation: ai_coding_submissions'); END;
