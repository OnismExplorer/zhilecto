-- Every model call that does not create a draft (answer grading) is counted here, so the hourly
-- AI quota covers all AI features.
CREATE TABLE ai_usage (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('grade')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_usage_owner_created_idx ON ai_usage (owner_id, created_at DESC);

ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_usage FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON ai_usage USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id());
GRANT SELECT, INSERT, DELETE ON ai_usage TO zhilecto_app;
