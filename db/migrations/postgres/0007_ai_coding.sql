CREATE TABLE ai_coding_submissions (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id uuid NOT NULL,
  request_id uuid NOT NULL,
  input_hash text NOT NULL,
  mode text NOT NULL CHECK(mode IN ('prompt','artifact')),
  content text NOT NULL CHECK(length(content) BETWEEN 1 AND 100000),
  planned_trials integer NOT NULL CHECK(planned_trials BETWEEN 1 AND 5),
  snapshot jsonb NOT NULL,
  trials jsonb NOT NULL DEFAULT '[]',
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','infra_failed','cancelled')),
  error text,
  lease_token uuid,
  lease_until timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE(owner_id,request_id),
  FOREIGN KEY(owner_id,question_id) REFERENCES questions(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX ai_coding_queue ON ai_coding_submissions(owner_id,status,created_at);
ALTER TABLE ai_coding_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_coding_submissions FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON ai_coding_submissions USING(owner_id=app.current_user_id()) WITH CHECK(owner_id=app.current_user_id());
GRANT SELECT,INSERT,UPDATE,DELETE ON ai_coding_submissions TO zhilecto_app;
