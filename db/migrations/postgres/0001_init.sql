-- 知拾 Zhilecto — initial schema
-- Ownership model: every business table carries owner_id. Row level security restricts
-- the application role (zhilecto_app) to rows whose owner_id matches the per-transaction
-- setting app.user_id. Composite foreign keys that include owner_id prevent links between
-- rows of different users even if a query bypasses application checks.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE SCHEMA IF NOT EXISTS app;

CREATE OR REPLACE FUNCTION app.current_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;

-- ---------------------------------------------------------------------------
-- Authentication (accessed only through src/lib/auth; no public sign-up)
-- ---------------------------------------------------------------------------

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 320),
  password_hash text NOT NULL,
  display_name  text CHECK (display_name IS NULL OR char_length(display_name) <= 50),
  created_at    timestamptz NOT NULL DEFAULT now(),
  disabled_at   timestamptz
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE auth_sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  user_agent   text
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id);

-- ---------------------------------------------------------------------------
-- Profile & taxonomy
-- ---------------------------------------------------------------------------

CREATE TABLE profiles (
  owner_id        uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  timezone        text NOT NULL DEFAULT 'Asia/Shanghai' CHECK (char_length(timezone) <= 64),
  daily_new_limit integer NOT NULL DEFAULT 5 CHECK (daily_new_limit BETWEEN 0 AND 20),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  version         integer NOT NULL DEFAULT 1
);

CREATE TABLE topics (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 50),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version    integer NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id)
);
CREATE UNIQUE INDEX topics_owner_name_key ON topics (owner_id, lower(name));

CREATE TABLE tags (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 30),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, id)
);
CREATE UNIQUE INDEX tags_owner_name_key ON tags (owner_id, lower(name));

-- ---------------------------------------------------------------------------
-- Content
-- ---------------------------------------------------------------------------

CREATE TABLE questions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id           uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  topic_id           uuid,
  external_id        text CHECK (external_id IS NULL OR char_length(external_id) BETWEEN 1 AND 100),
  prompt             text NOT NULL CHECK (char_length(btrim(prompt)) BETWEEN 1 AND 10000),
  key_points_md      text NOT NULL DEFAULT '' CHECK (char_length(key_points_md) <= 100000),
  answer_md          text NOT NULL CHECK (char_length(btrim(answer_md)) BETWEEN 1 AND 100000),
  personal_answer_md text NOT NULL DEFAULT '' CHECK (char_length(personal_answer_md) <= 100000),
  pitfalls_md        text NOT NULL DEFAULT '' CHECK (char_length(pitfalls_md) <= 100000),
  difficulty         text NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  source_url         text CHECK (source_url IS NULL OR char_length(source_url) <= 2000),
  source_note        text CHECK (source_note IS NULL OR char_length(source_note) <= 500),
  archived_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  version            integer NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id),
  FOREIGN KEY (owner_id, topic_id) REFERENCES topics (owner_id, id) ON DELETE SET NULL (topic_id)
);
CREATE UNIQUE INDEX questions_owner_external_key ON questions (owner_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX questions_owner_topic_idx ON questions (owner_id, topic_id);
CREATE INDEX questions_owner_updated_idx ON questions (owner_id, updated_at DESC);
CREATE INDEX questions_owner_created_idx ON questions (owner_id, created_at);
CREATE INDEX questions_prompt_trgm_idx ON questions USING gin (prompt gin_trgm_ops);

CREATE TABLE knowledge_items (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  topic_id       uuid,
  title          text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  summary        text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 300),
  body_md        text NOT NULL CHECK (char_length(btrim(body_md)) BETWEEN 1 AND 100000),
  source_url     text CHECK (source_url IS NULL OR char_length(source_url) <= 2000),
  source_note    text CHECK (source_note IS NULL OR char_length(source_note) <= 500),
  archived_at    timestamptz,
  last_viewed_at timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  version        integer NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id),
  FOREIGN KEY (owner_id, topic_id) REFERENCES topics (owner_id, id) ON DELETE SET NULL (topic_id)
);
CREATE INDEX knowledge_owner_topic_idx ON knowledge_items (owner_id, topic_id);
CREATE INDEX knowledge_owner_updated_idx ON knowledge_items (owner_id, updated_at DESC);
CREATE INDEX knowledge_title_trgm_idx ON knowledge_items USING gin (title gin_trgm_ops);

CREATE TABLE question_tags (
  owner_id    uuid NOT NULL,
  question_id uuid NOT NULL,
  tag_id      uuid NOT NULL,
  PRIMARY KEY (question_id, tag_id),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, tag_id) REFERENCES tags (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX question_tags_tag_idx ON question_tags (tag_id);

CREATE TABLE knowledge_tags (
  owner_id     uuid NOT NULL,
  knowledge_id uuid NOT NULL,
  tag_id       uuid NOT NULL,
  PRIMARY KEY (knowledge_id, tag_id),
  FOREIGN KEY (owner_id, knowledge_id) REFERENCES knowledge_items (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, tag_id) REFERENCES tags (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX knowledge_tags_tag_idx ON knowledge_tags (tag_id);

CREATE TABLE question_knowledge (
  owner_id     uuid NOT NULL,
  question_id  uuid NOT NULL,
  knowledge_id uuid NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (question_id, knowledge_id),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, knowledge_id) REFERENCES knowledge_items (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX question_knowledge_knowledge_idx ON question_knowledge (knowledge_id);

-- ---------------------------------------------------------------------------
-- Practice & review
-- ---------------------------------------------------------------------------

CREATE TABLE practice_sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('daily', 'custom')),
  target_count    integer NOT NULL CHECK (target_count BETWEEN 1 AND 50),
  filter_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed', 'abandoned')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  ended_at        timestamptz,
  version         integer NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id)
);
-- One open (active or paused) session per account.
CREATE UNIQUE INDEX practice_sessions_one_open_key ON practice_sessions (owner_id) WHERE status IN ('active', 'paused');
CREATE INDEX practice_sessions_owner_created_idx ON practice_sessions (owner_id, created_at DESC);

CREATE TABLE practice_session_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL,
  session_id  uuid NOT NULL,
  question_id uuid NOT NULL,
  position    integer NOT NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'rated', 'skipped', 'unavailable')),
  rating      text CHECK (rating IN ('again', 'hard', 'good')),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, id),
  UNIQUE (session_id, position),
  UNIQUE (session_id, question_id),
  FOREIGN KEY (owner_id, session_id) REFERENCES practice_sessions (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);

CREATE TABLE review_states (
  question_id      uuid PRIMARY KEY,
  owner_id         uuid NOT NULL,
  last_rating      text CHECK (last_rating IN ('again', 'hard', 'good')),
  familiar_streak  integer NOT NULL DEFAULT 0 CHECK (familiar_streak >= 0),
  review_count     integer NOT NULL DEFAULT 0 CHECK (review_count >= 0),
  last_reviewed_at timestamptz,
  due_at           timestamptz,
  version          integer NOT NULL DEFAULT 1,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX review_states_owner_due_idx ON review_states (owner_id, due_at);

CREATE TABLE review_logs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id          uuid NOT NULL,
  question_id       uuid NOT NULL,
  rating            text NOT NULL CHECK (rating IN ('again', 'hard', 'good')),
  reviewed_at       timestamptz NOT NULL,
  previous_due_at   timestamptz,
  next_due_at       timestamptz NOT NULL,
  interval_seconds  integer NOT NULL CHECK (interval_seconds > 0),
  familiar_streak   integer NOT NULL CHECK (familiar_streak >= 0),
  was_new           boolean NOT NULL,
  algorithm_version text NOT NULL,
  request_id        uuid NOT NULL,
  session_item_id   uuid,
  UNIQUE (owner_id, request_id),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, session_item_id) REFERENCES practice_session_items (owner_id, id) ON DELETE SET NULL (session_item_id)
);
-- At most one effective rating per session item.
CREATE UNIQUE INDEX review_logs_session_item_key ON review_logs (session_item_id) WHERE session_item_id IS NOT NULL;
CREATE INDEX review_logs_owner_reviewed_idx ON review_logs (owner_id, reviewed_at DESC);
CREATE INDEX review_logs_question_idx ON review_logs (question_id, reviewed_at DESC);

CREATE TABLE review_reset_events (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid NOT NULL,
  question_id    uuid NOT NULL,
  reset_at       timestamptz NOT NULL DEFAULT now(),
  previous_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX review_reset_events_question_idx ON review_reset_events (question_id, reset_at DESC);

-- ---------------------------------------------------------------------------
-- Import jobs (idempotent confirmation of imports and restores)
-- ---------------------------------------------------------------------------

CREATE TABLE import_jobs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  request_id  uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('questions_csv', 'knowledge_md', 'backup_restore')),
  file_name   text,
  file_digest text,
  result      jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, request_id)
);

-- ---------------------------------------------------------------------------
-- Row level security & privileges for the application role
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'profiles', 'topics', 'tags', 'questions', 'knowledge_items',
    'question_tags', 'knowledge_tags', 'question_knowledge',
    'practice_sessions', 'practice_session_items',
    'review_states', 'review_logs', 'review_reset_events', 'import_jobs'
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

GRANT USAGE ON SCHEMA app TO zhilecto_app;
GRANT EXECUTE ON FUNCTION app.current_user_id() TO zhilecto_app;

-- Authentication tables: the app may look users up and manage its own sessions,
-- but cannot create or delete accounts (done with the admin CLI).
GRANT SELECT, UPDATE (password_hash, display_name) ON users TO zhilecto_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_sessions TO zhilecto_app;
