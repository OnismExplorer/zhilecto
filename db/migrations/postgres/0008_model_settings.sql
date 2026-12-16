-- No app-role grants: these tables require the schema-owner connection and
-- explicit server-side authorization. Keys never enter client props or exports.
CREATE TABLE system_administrators (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
);
INSERT INTO system_administrators(user_id) SELECT id FROM users WHERE disabled_at IS NULL ORDER BY created_at,id LIMIT 1;
CREATE TABLE system_settings (
  id integer PRIMARY KEY CHECK(id=1),
  deployment_mode text NOT NULL DEFAULT 'private' CHECK(deployment_mode IN ('private','public'))
);
INSERT INTO system_settings(id) VALUES(1);
CREATE TABLE ai_model_settings (
  scope text PRIMARY KEY,
  owner_id uuid REFERENCES users(id) ON DELETE CASCADE,
  model text NOT NULL,
  base_url text,
  encrypted_key text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  source text NOT NULL DEFAULT 'personal' CHECK(source IN ('personal','system'))
);
CREATE TABLE ai_access_requests (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL CHECK(status IN ('pending','approved','rejected')),
  reason text NOT NULL,
  review_note text NOT NULL DEFAULT '',
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL
);
