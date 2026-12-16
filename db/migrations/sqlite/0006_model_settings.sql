-- Configuration is accessed only through server-side authorization checks.
CREATE TABLE system_administrators (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
);
-- Preserve the existing installation owner's access on upgrade.
INSERT INTO system_administrators(user_id) SELECT id FROM users WHERE disabled_at IS NULL ORDER BY created_at,id LIMIT 1;
CREATE TABLE system_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  deployment_mode TEXT NOT NULL DEFAULT 'private' CHECK(deployment_mode IN ('private','public'))
);
INSERT INTO system_settings(id) VALUES(1);
CREATE TABLE ai_model_settings (
  scope TEXT PRIMARY KEY,
  owner_id UUID REFERENCES users(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  base_url TEXT,
  encrypted_key TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT true,
  source TEXT NOT NULL DEFAULT 'personal' CHECK(source IN ('personal','system'))
);
CREATE TABLE ai_access_requests (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
  reason TEXT NOT NULL,
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMP NOT NULL
);

-- These tables are mutated only by authorized server services via withAdmin.
CREATE TRIGGER administrators_insert BEFORE INSERT ON system_administrators WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER administrators_update BEFORE UPDATE ON system_administrators WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER administrators_delete BEFORE DELETE ON system_administrators WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER system_settings_insert BEFORE INSERT ON system_settings WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER system_settings_update BEFORE UPDATE ON system_settings WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER system_settings_delete BEFORE DELETE ON system_settings WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER ai_model_settings_insert BEFORE INSERT ON ai_model_settings WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER ai_model_settings_update BEFORE UPDATE ON ai_model_settings WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER ai_model_settings_delete BEFORE DELETE ON ai_model_settings WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER ai_access_requests_insert BEFORE INSERT ON ai_access_requests WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER ai_access_requests_update BEFORE UPDATE ON ai_access_requests WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER ai_access_requests_delete BEFORE DELETE ON ai_access_requests WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
