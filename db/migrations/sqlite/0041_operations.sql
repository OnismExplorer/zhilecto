-- Mirrors db/migrations/postgres/0044_operations.sql (SQLite has no row level security to open).
CREATE TABLE system_jobs (
  name        TEXT PRIMARY KEY CHECK (length(name) BETWEEN 1 AND 40),
  started_at  TIMESTAMP NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  ok          BOOLEAN NOT NULL,
  ok_at       TIMESTAMP,
  error       TEXT CHECK (error IS NULL OR length(error) <= 1000),
  detail      JSON
);
CREATE TRIGGER system_jobs_insert BEFORE INSERT ON system_jobs WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER system_jobs_update BEFORE UPDATE ON system_jobs WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER system_jobs_delete BEFORE DELETE ON system_jobs WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;

ALTER TABLE system_settings ADD COLUMN backup_alert_hours INTEGER NOT NULL DEFAULT 48 CHECK (backup_alert_hours BETWEEN 0 AND 8760);
ALTER TABLE system_settings ADD COLUMN backup_alert_at TIMESTAMP;
ALTER TABLE system_settings ADD COLUMN ai_hourly_limit INTEGER NOT NULL DEFAULT 30 CHECK (ai_hourly_limit BETWEEN 1 AND 1000);
ALTER TABLE system_settings ADD COLUMN ai_daily_limit INTEGER CHECK (ai_daily_limit IS NULL OR ai_daily_limit BETWEEN 1 AND 100000);
ALTER TABLE system_settings ADD COLUMN maintenance BOOLEAN NOT NULL DEFAULT 0;
ALTER TABLE system_settings ADD COLUMN maintenance_message TEXT NOT NULL DEFAULT '' CHECK (length(maintenance_message) <= 300);
ALTER TABLE system_settings ADD COLUMN maintenance_at TIMESTAMP;

CREATE TABLE ai_user_limits (
  user_id      UUID PRIMARY KEY NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  hourly_limit INTEGER CHECK (hourly_limit IS NULL OR hourly_limit BETWEEN 0 AND 1000),
  daily_limit  INTEGER CHECK (daily_limit IS NULL OR daily_limit BETWEEN 0 AND 100000),
  updated_at   TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TRIGGER ai_user_limits_insert BEFORE INSERT ON ai_user_limits WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER ai_user_limits_update BEFORE UPDATE ON ai_user_limits WHEN app_user_id() IS NOT NULL BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;
CREATE TRIGGER ai_user_limits_delete BEFORE DELETE ON ai_user_limits WHEN app_user_id() IS NOT NULL AND OLD.user_id IS NOT app_user_id() BEGIN SELECT RAISE(ABORT,'owner_isolation'); END;

ALTER TABLE ai_usage ADD COLUMN feature TEXT NOT NULL DEFAULT '' CHECK (length(feature) <= 40);
ALTER TABLE ai_usage ADD COLUMN model TEXT CHECK (model IS NULL OR length(model) <= 200);
ALTER TABLE ai_usage ADD COLUMN shared BOOLEAN NOT NULL DEFAULT 0;
ALTER TABLE ai_usage ADD COLUMN input_tokens INTEGER CHECK (input_tokens IS NULL OR input_tokens >= 0);
ALTER TABLE ai_usage ADD COLUMN output_tokens INTEGER CHECK (output_tokens IS NULL OR output_tokens >= 0);
ALTER TABLE ai_usage ADD COLUMN succeeded BOOLEAN;
ALTER TABLE ai_usage ADD COLUMN ref_id UUID;
CREATE INDEX ai_usage_created_idx ON ai_usage (created_at);
