-- 系统状态、AI 用量与限额、维护模式 (src/features/system, src/features/ai/usage.ts). Site-wide tables
-- have no app-role grants: only the schema-owner connection reads and writes them.

-- The last run of every background job (the scheduler's, and the database backup).
CREATE TABLE system_jobs (
  name        text PRIMARY KEY CHECK (char_length(name) BETWEEN 1 AND 40),
  started_at  timestamptz NOT NULL,
  duration_ms integer NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  ok          boolean NOT NULL,
  ok_at       timestamptz,
  error       text CHECK (error IS NULL OR char_length(error) <= 1000),
  detail      jsonb
);

ALTER TABLE system_settings
  -- Email when the last recorded backup is older than this many hours (0: never).
  ADD COLUMN backup_alert_hours integer NOT NULL DEFAULT 48 CHECK (backup_alert_hours BETWEEN 0 AND 8760),
  ADD COLUMN backup_alert_at timestamptz,
  -- Calls each account may make in an hour; and, of the shared model, in a day (null: no limit).
  ADD COLUMN ai_hourly_limit integer NOT NULL DEFAULT 30 CHECK (ai_hourly_limit BETWEEN 1 AND 1000),
  ADD COLUMN ai_daily_limit integer CHECK (ai_daily_limit IS NULL OR ai_daily_limit BETWEEN 1 AND 100000),
  ADD COLUMN maintenance boolean NOT NULL DEFAULT false,
  ADD COLUMN maintenance_message text NOT NULL DEFAULT '' CHECK (char_length(maintenance_message) <= 300),
  ADD COLUMN maintenance_at timestamptz;

-- One account's own limits, in place of the site's (null: the site's).
CREATE TABLE ai_user_limits (
  user_id      uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  hourly_limit integer CHECK (hourly_limit IS NULL OR hourly_limit BETWEEN 0 AND 1000),
  daily_limit  integer CHECK (daily_limit IS NULL OR daily_limit BETWEEN 0 AND 100000),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- What each call was for and what came of it (kept for half a year). succeeded: null while running.
ALTER TABLE ai_usage
  ADD COLUMN feature text NOT NULL DEFAULT '' CHECK (char_length(feature) <= 40),
  ADD COLUMN model text CHECK (model IS NULL OR char_length(model) <= 200),
  ADD COLUMN shared boolean NOT NULL DEFAULT false,
  ADD COLUMN input_tokens integer CHECK (input_tokens IS NULL OR input_tokens >= 0),
  ADD COLUMN output_tokens integer CHECK (output_tokens IS NULL OR output_tokens >= 0),
  ADD COLUMN succeeded boolean,
  ADD COLUMN ref_id uuid;
CREATE INDEX ai_usage_created_idx ON ai_usage (created_at);
GRANT UPDATE ON ai_usage TO zhilecto_app;

-- Row level security is forced on learners' tables, so the schema owner counted nothing in them.
-- These let it count for the console, in transactions that ask for it (app.site_counts).
CREATE POLICY site_counts ON questions FOR SELECT TO CURRENT_USER USING (current_setting('app.site_counts', true) = 'on');
CREATE POLICY site_counts ON knowledge_items FOR SELECT TO CURRENT_USER USING (current_setting('app.site_counts', true) = 'on');
CREATE POLICY site_counts ON review_logs FOR SELECT TO CURRENT_USER USING (current_setting('app.site_counts', true) = 'on');
CREATE POLICY site_counts ON ai_usage FOR SELECT TO CURRENT_USER USING (current_setting('app.site_counts', true) = 'on');
