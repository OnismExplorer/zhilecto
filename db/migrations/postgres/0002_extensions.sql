-- 知拾 Zhilecto — P1/P2 features and known-limitation fixes
--   * GitHub sign-in (oauth_accounts), password-less accounts, database login throttle
--   * favorites, study plans, knowledge review cards, attachments, offline packs
--   * FSRS scheduler parameters, AI drafts, mock interviews, shared/collaborative banks

-- ---------------------------------------------------------------------------
-- Authentication
-- ---------------------------------------------------------------------------

ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN avatar_url text CHECK (avatar_url IS NULL OR char_length(avatar_url) <= 500);

CREATE TABLE oauth_accounts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  provider         text NOT NULL CHECK (provider IN ('github')),
  provider_user_id text NOT NULL CHECK (char_length(provider_user_id) BETWEEN 1 AND 100),
  login            text CHECK (login IS NULL OR char_length(login) <= 100),
  email            text CHECK (email IS NULL OR char_length(email) <= 320),
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_login_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_user_id),
  UNIQUE (user_id, provider)
);

-- Shared login throttle (replaces the per-process memory map; works across instances).
CREATE TABLE login_attempts (
  id           bigserial PRIMARY KEY,
  key_hash     text NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_attempts_key_idx ON login_attempts (key_hash, attempted_at);

GRANT INSERT (email, password_hash, display_name, avatar_url) ON users TO zhilecto_app;
GRANT UPDATE (avatar_url) ON users TO zhilecto_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON oauth_accounts TO zhilecto_app;
GRANT SELECT, INSERT, DELETE ON login_attempts TO zhilecto_app;
GRANT USAGE ON SEQUENCE login_attempts_id_seq TO zhilecto_app;

-- ---------------------------------------------------------------------------
-- Scheduler settings, favorites, review extensions
-- ---------------------------------------------------------------------------

ALTER TABLE profiles
  ADD COLUMN scheduler text NOT NULL DEFAULT 'fixed' CHECK (scheduler IN ('fixed', 'fsrs')),
  ADD COLUMN scheduler_params jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE questions ADD COLUMN starred_at timestamptz;
ALTER TABLE knowledge_items ADD COLUMN starred_at timestamptz;
CREATE INDEX questions_owner_starred_idx ON questions (owner_id, starred_at) WHERE starred_at IS NOT NULL;
CREATE INDEX questions_answer_trgm_idx ON questions USING gin (answer_md gin_trgm_ops);
CREATE INDEX knowledge_body_trgm_idx ON knowledge_items USING gin (body_md gin_trgm_ops);

ALTER TABLE review_states
  ADD COLUMN stability double precision,
  ADD COLUMN memory_difficulty double precision;

ALTER TABLE review_logs
  ADD COLUMN source text NOT NULL DEFAULT 'practice' CHECK (source IN ('practice', 'offline', 'interview')),
  ADD COLUMN stability double precision,
  ADD COLUMN memory_difficulty double precision;

ALTER TABLE import_jobs DROP CONSTRAINT import_jobs_kind_check;
ALTER TABLE import_jobs ADD CONSTRAINT import_jobs_kind_check CHECK (kind IN (
  'questions_csv', 'questions_xlsx', 'knowledge_md', 'knowledge_batch', 'backup_restore', 'backup_merge', 'offline_sync'
));

-- ---------------------------------------------------------------------------
-- Knowledge review cards
-- ---------------------------------------------------------------------------

CREATE TABLE knowledge_review_states (
  knowledge_id      uuid PRIMARY KEY,
  owner_id          uuid NOT NULL,
  last_rating       text CHECK (last_rating IN ('again', 'hard', 'good')),
  familiar_streak   integer NOT NULL DEFAULT 0 CHECK (familiar_streak >= 0),
  review_count      integer NOT NULL DEFAULT 0 CHECK (review_count >= 0),
  last_reviewed_at  timestamptz,
  due_at            timestamptz,
  stability         double precision,
  memory_difficulty double precision,
  version           integer NOT NULL DEFAULT 1,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, knowledge_id) REFERENCES knowledge_items (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX knowledge_review_states_owner_due_idx ON knowledge_review_states (owner_id, due_at);

CREATE TABLE knowledge_review_logs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id          uuid NOT NULL,
  knowledge_id      uuid NOT NULL,
  rating            text NOT NULL CHECK (rating IN ('again', 'hard', 'good')),
  reviewed_at       timestamptz NOT NULL,
  next_due_at       timestamptz NOT NULL,
  interval_seconds  integer NOT NULL CHECK (interval_seconds > 0),
  was_new           boolean NOT NULL,
  algorithm_version text NOT NULL,
  request_id        uuid NOT NULL,
  UNIQUE (owner_id, request_id),
  FOREIGN KEY (owner_id, knowledge_id) REFERENCES knowledge_items (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX knowledge_review_logs_owner_idx ON knowledge_review_logs (owner_id, reviewed_at DESC);

-- ---------------------------------------------------------------------------
-- Attachments (images in Markdown, interview recordings). Stored in the database so backups,
-- restores and both drivers behave the same; served only to the owner (or via a shared bank).
-- ---------------------------------------------------------------------------

CREATE TABLE attachments (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('image', 'audio')),
  mime       text NOT NULL CHECK (char_length(mime) <= 100),
  byte_size  integer NOT NULL CHECK (byte_size > 0),
  sha256     text NOT NULL,
  file_name  text CHECK (file_name IS NULL OR char_length(file_name) <= 255),
  data       bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, sha256)
);
CREATE INDEX attachments_owner_created_idx ON attachments (owner_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Offline packs (issued snapshots; offline ratings are accepted only for issued packs)
-- ---------------------------------------------------------------------------

CREATE TABLE offline_packs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name           text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  question_count integer NOT NULL CHECK (question_count >= 0),
  filter         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, id)
);

-- ---------------------------------------------------------------------------
-- Study plans
-- ---------------------------------------------------------------------------

CREATE TABLE study_plans (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  target_role text NOT NULL DEFAULT '' CHECK (char_length(target_role) <= 60),
  target_date date,
  daily_goal  integer NOT NULL DEFAULT 10 CHECK (daily_goal BETWEEN 1 AND 100),
  notes       text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  version     integer NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id)
);

CREATE TABLE study_plan_topics (
  owner_id uuid NOT NULL,
  plan_id  uuid NOT NULL,
  topic_id uuid NOT NULL,
  PRIMARY KEY (plan_id, topic_id),
  FOREIGN KEY (owner_id, plan_id) REFERENCES study_plans (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, topic_id) REFERENCES topics (owner_id, id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- AI drafts: model output waits here until the user confirms it
-- ---------------------------------------------------------------------------

CREATE TABLE ai_drafts (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id           uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind               text NOT NULL CHECK (kind IN ('split', 'classify', 'followup')),
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'discarded')),
  title              text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  source_question_id uuid,
  payload            jsonb NOT NULL,
  model              text NOT NULL CHECK (char_length(model) <= 100),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  version            integer NOT NULL DEFAULT 1
);
CREATE INDEX ai_drafts_owner_status_idx ON ai_drafts (owner_id, status, created_at DESC);

-- ---------------------------------------------------------------------------
-- Mock interviews
-- ---------------------------------------------------------------------------

CREATE TABLE interview_sessions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id             uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title                text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  mode                 text NOT NULL CHECK (mode IN ('voice', 'text')),
  seconds_per_question integer CHECK (seconds_per_question IS NULL OR seconds_per_question BETWEEN 30 AND 1800),
  status               text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'abandoned')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  ended_at             timestamptz,
  UNIQUE (owner_id, id)
);
CREATE INDEX interview_sessions_owner_idx ON interview_sessions (owner_id, created_at DESC);

CREATE TABLE interview_answers (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id            uuid NOT NULL,
  session_id          uuid NOT NULL,
  question_id         uuid NOT NULL,
  position            integer NOT NULL,
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'answered', 'skipped')),
  audio_attachment_id uuid,
  transcript          text NOT NULL DEFAULT '' CHECK (char_length(transcript) <= 20000),
  duration_ms         integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  rating              text CHECK (rating IN ('again', 'hard', 'good')),
  answered_at         timestamptz,
  rated_at            timestamptz,
  UNIQUE (session_id, position),
  FOREIGN KEY (owner_id, session_id) REFERENCES interview_sessions (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, audio_attachment_id) REFERENCES attachments (owner_id, id) ON DELETE SET NULL (audio_attachment_id)
);

-- ---------------------------------------------------------------------------
-- Shared & collaborative banks. A bank is owned by one user; members (editor/viewer) can
-- read it, editors can change its questions, anyone with the share link can read it, and
-- subscribers copy its questions into their own private library.
-- ---------------------------------------------------------------------------

CREATE TABLE banks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  description  text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  share_token  text UNIQUE CHECK (share_token IS NULL OR char_length(share_token) BETWEEN 16 AND 64),
  invite_token text UNIQUE CHECK (invite_token IS NULL OR char_length(invite_token) BETWEEN 16 AND 64),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  version      integer NOT NULL DEFAULT 1
);

CREATE TABLE bank_members (
  bank_id   uuid NOT NULL REFERENCES banks (id) ON DELETE CASCADE,
  user_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role      text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bank_id, user_id)
);
CREATE INDEX bank_members_user_idx ON bank_members (user_id);

CREATE TABLE bank_questions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id       uuid NOT NULL REFERENCES banks (id) ON DELETE CASCADE,
  prompt        text NOT NULL CHECK (char_length(btrim(prompt)) BETWEEN 1 AND 10000),
  key_points_md text NOT NULL DEFAULT '' CHECK (char_length(key_points_md) <= 100000),
  answer_md     text NOT NULL CHECK (char_length(btrim(answer_md)) BETWEEN 1 AND 100000),
  pitfalls_md   text NOT NULL DEFAULT '' CHECK (char_length(pitfalls_md) <= 100000),
  difficulty    text NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  topic_name    text NOT NULL DEFAULT '' CHECK (char_length(topic_name) <= 50),
  tag_names     jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by    uuid REFERENCES users (id) ON DELETE SET NULL,
  updated_by    uuid REFERENCES users (id) ON DELETE SET NULL,
  archived_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  version       integer NOT NULL DEFAULT 1
);
CREATE INDEX bank_questions_bank_idx ON bank_questions (bank_id, updated_at DESC);

CREATE TABLE bank_subscriptions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  bank_id        uuid NOT NULL REFERENCES banks (id) ON DELETE CASCADE,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_synced_at timestamptz,
  UNIQUE (owner_id, bank_id)
);

-- Local copies of subscribed questions remember where they came from.
ALTER TABLE questions
  ADD COLUMN origin_bank_question_id uuid REFERENCES bank_questions (id) ON DELETE SET NULL,
  ADD COLUMN origin_version integer,
  ADD COLUMN origin_local_version integer;
CREATE UNIQUE INDEX questions_owner_origin_key ON questions (owner_id, origin_bank_question_id)
  WHERE origin_bank_question_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'knowledge_review_states', 'knowledge_review_logs', 'attachments', 'offline_packs',
    'study_plans', 'study_plan_topics', 'ai_drafts', 'interview_sessions', 'interview_answers',
    'bank_subscriptions'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY owner_isolation ON %I USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id())',
      t
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO zhilecto_app', t);
  END LOOP;
END $$;

-- Bank access is shared between users. Policies call SECURITY DEFINER helpers (owned by the
-- schema owner, which is exempt from these non-forced policies) to avoid policy recursion.
CREATE OR REPLACE FUNCTION app.current_share_token() RETURNS text
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.share_token', true), '') $$;
CREATE OR REPLACE FUNCTION app.current_invite_token() RETURNS text
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.invite_token', true), '') $$;

CREATE OR REPLACE FUNCTION app.bank_role(p_bank uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT role FROM bank_members WHERE bank_id = p_bank AND user_id = app.current_user_id()
$$;
CREATE OR REPLACE FUNCTION app.bank_shared(p_bank uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM banks WHERE id = p_bank AND share_token IS NOT NULL AND share_token = app.current_share_token())
$$;
CREATE OR REPLACE FUNCTION app.bank_invited(p_bank uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM banks WHERE id = p_bank AND invite_token IS NOT NULL AND invite_token = app.current_invite_token())
$$;
CREATE OR REPLACE FUNCTION app.bank_owned(p_bank uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM banks WHERE id = p_bank AND owner_id = app.current_user_id())
$$;
GRANT EXECUTE ON FUNCTION app.current_share_token(), app.current_invite_token(), app.bank_role(uuid),
  app.bank_shared(uuid), app.bank_invited(uuid), app.bank_owned(uuid) TO zhilecto_app;

ALTER TABLE banks ENABLE ROW LEVEL SECURITY;
CREATE POLICY bank_read ON banks FOR SELECT USING (
  owner_id = app.current_user_id() OR app.bank_role(id) IS NOT NULL OR app.bank_shared(id) OR app.bank_invited(id)
);
CREATE POLICY bank_insert ON banks FOR INSERT WITH CHECK (owner_id = app.current_user_id());
CREATE POLICY bank_update ON banks FOR UPDATE USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id());
CREATE POLICY bank_delete ON banks FOR DELETE USING (owner_id = app.current_user_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON banks TO zhilecto_app;

ALTER TABLE bank_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY bank_members_read ON bank_members FOR SELECT USING (
  user_id = app.current_user_id() OR app.bank_role(bank_id) IS NOT NULL
);
CREATE POLICY bank_members_insert ON bank_members FOR INSERT WITH CHECK (
  app.bank_owned(bank_id)
  OR (user_id = app.current_user_id() AND role IN ('editor', 'viewer') AND app.bank_invited(bank_id))
  OR (user_id = app.current_user_id() AND role = 'viewer' AND app.bank_shared(bank_id))
);
CREATE POLICY bank_members_update ON bank_members FOR UPDATE USING (app.bank_owned(bank_id)) WITH CHECK (app.bank_owned(bank_id));
CREATE POLICY bank_members_delete ON bank_members FOR DELETE USING (
  app.bank_owned(bank_id) OR (user_id = app.current_user_id() AND role <> 'owner')
);
GRANT SELECT, INSERT, UPDATE, DELETE ON bank_members TO zhilecto_app;

ALTER TABLE bank_questions ENABLE ROW LEVEL SECURITY;
CREATE POLICY bank_questions_read ON bank_questions FOR SELECT USING (
  app.bank_role(bank_id) IS NOT NULL OR app.bank_shared(bank_id)
);
CREATE POLICY bank_questions_write ON bank_questions FOR INSERT WITH CHECK (app.bank_role(bank_id) IN ('owner', 'editor'));
CREATE POLICY bank_questions_update ON bank_questions FOR UPDATE
  USING (app.bank_role(bank_id) IN ('owner', 'editor')) WITH CHECK (app.bank_role(bank_id) IN ('owner', 'editor'));
CREATE POLICY bank_questions_delete ON bank_questions FOR DELETE USING (app.bank_role(bank_id) IN ('owner', 'editor'));
GRANT SELECT, INSERT, UPDATE, DELETE ON bank_questions TO zhilecto_app;
