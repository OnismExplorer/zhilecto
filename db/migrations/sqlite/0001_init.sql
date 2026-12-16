-- 知拾 Zhilecto — initial schema (SQLite)
-- Mirrors db/migrations/postgres/0001_init.sql. SQLite has no row level security, so:
--   * every query in the application filters by owner_id explicitly (src/lib/db: tx.owner());
--   * write-guard triggers (end of file) reject inserts, updates and deletes of rows whose
--     owner_id differs from the transaction's user (app_user_id(), registered by the driver);
--   * same-owner triggers stand in for PostgreSQL's composite "ON DELETE SET NULL (col)" keys.
-- Timestamps are ISO-8601 UTC text (YYYY-MM-DDTHH:MM:SS.sssZ), which sorts chronologically.

-- ---------------------------------------------------------------------------
-- Authentication
-- ---------------------------------------------------------------------------

CREATE TABLE users (
  id            UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  email         TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 320),
  password_hash TEXT,
  display_name  TEXT CHECK (display_name IS NULL OR length(display_name) <= 50),
  avatar_url    TEXT CHECK (avatar_url IS NULL OR length(avatar_url) <= 500),
  created_at    TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  disabled_at   TIMESTAMP
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE auth_sessions (
  id           UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  user_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  created_at   TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at   TIMESTAMP NOT NULL,
  user_agent   TEXT
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id);

-- ---------------------------------------------------------------------------
-- Profile & taxonomy
-- ---------------------------------------------------------------------------

CREATE TABLE profiles (
  owner_id        UUID PRIMARY KEY NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  timezone        TEXT NOT NULL DEFAULT 'Asia/Shanghai' CHECK (length(timezone) <= 64),
  daily_new_limit INTEGER NOT NULL DEFAULT 5 CHECK (daily_new_limit BETWEEN 0 AND 20),
  scheduler       TEXT NOT NULL DEFAULT 'fixed' CHECK (scheduler IN ('fixed', 'fsrs')),
  scheduler_params JSON NOT NULL DEFAULT '{}',
  created_at      TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at      TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  version         INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE topics (
  id         UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name       TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 50),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  version    INTEGER NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id)
);
CREATE UNIQUE INDEX topics_owner_name_key ON topics (owner_id, lower(name));

CREATE TABLE tags (
  id         UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name       TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 30),
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (owner_id, id)
);
CREATE UNIQUE INDEX tags_owner_name_key ON tags (owner_id, lower(name));

-- ---------------------------------------------------------------------------
-- Content
-- ---------------------------------------------------------------------------

CREATE TABLE questions (
  id                 UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id           UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  topic_id           UUID REFERENCES topics (id) ON DELETE SET NULL,
  external_id        TEXT CHECK (external_id IS NULL OR length(external_id) BETWEEN 1 AND 100),
  prompt             TEXT NOT NULL CHECK (length(trim(prompt)) BETWEEN 1 AND 10000),
  key_points_md      TEXT NOT NULL DEFAULT '' CHECK (length(key_points_md) <= 100000),
  answer_md          TEXT NOT NULL CHECK (length(trim(answer_md)) BETWEEN 1 AND 100000),
  personal_answer_md TEXT NOT NULL DEFAULT '' CHECK (length(personal_answer_md) <= 100000),
  pitfalls_md        TEXT NOT NULL DEFAULT '' CHECK (length(pitfalls_md) <= 100000),
  difficulty         TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  source_url         TEXT CHECK (source_url IS NULL OR length(source_url) <= 2000),
  source_note        TEXT CHECK (source_note IS NULL OR length(source_note) <= 500),
  archived_at        TIMESTAMP,
  starred_at         TIMESTAMP,
  -- No foreign key: a cascading SET NULL from another user's bank would trip the owner write guards.
  -- A dangling origin id simply means the upstream question is gone (see features/banks).
  origin_bank_question_id UUID,
  origin_version     INTEGER,
  origin_local_version INTEGER,
  created_at         TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at         TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  version            INTEGER NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id)
);
CREATE INDEX questions_owner_starred_idx ON questions (owner_id, starred_at) WHERE starred_at IS NOT NULL;
CREATE UNIQUE INDEX questions_owner_origin_key ON questions (owner_id, origin_bank_question_id) WHERE origin_bank_question_id IS NOT NULL;
CREATE UNIQUE INDEX questions_owner_external_key ON questions (owner_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX questions_owner_topic_idx ON questions (owner_id, topic_id);
CREATE INDEX questions_owner_updated_idx ON questions (owner_id, updated_at DESC);
CREATE INDEX questions_owner_created_idx ON questions (owner_id, created_at);
CREATE INDEX questions_topic_idx ON questions (topic_id);

CREATE TABLE knowledge_items (
  id             UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id       UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  topic_id       UUID REFERENCES topics (id) ON DELETE SET NULL,
  title          TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  summary        TEXT NOT NULL DEFAULT '' CHECK (length(summary) <= 300),
  body_md        TEXT NOT NULL CHECK (length(trim(body_md)) BETWEEN 1 AND 100000),
  source_url     TEXT CHECK (source_url IS NULL OR length(source_url) <= 2000),
  source_note    TEXT CHECK (source_note IS NULL OR length(source_note) <= 500),
  archived_at    TIMESTAMP,
  starred_at     TIMESTAMP,
  last_viewed_at TIMESTAMP,
  created_at     TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at     TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  version        INTEGER NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id)
);
CREATE INDEX knowledge_owner_topic_idx ON knowledge_items (owner_id, topic_id);
CREATE INDEX knowledge_owner_updated_idx ON knowledge_items (owner_id, updated_at DESC);
CREATE INDEX knowledge_topic_idx ON knowledge_items (topic_id);

CREATE TABLE question_tags (
  owner_id    UUID NOT NULL,
  question_id UUID NOT NULL,
  tag_id      UUID NOT NULL,
  PRIMARY KEY (question_id, tag_id),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, tag_id) REFERENCES tags (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX question_tags_tag_idx ON question_tags (tag_id);

CREATE TABLE knowledge_tags (
  owner_id     UUID NOT NULL,
  knowledge_id UUID NOT NULL,
  tag_id       UUID NOT NULL,
  PRIMARY KEY (knowledge_id, tag_id),
  FOREIGN KEY (owner_id, knowledge_id) REFERENCES knowledge_items (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, tag_id) REFERENCES tags (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX knowledge_tags_tag_idx ON knowledge_tags (tag_id);

CREATE TABLE question_knowledge (
  owner_id     UUID NOT NULL,
  question_id  UUID NOT NULL,
  knowledge_id UUID NOT NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (question_id, knowledge_id),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, knowledge_id) REFERENCES knowledge_items (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX question_knowledge_knowledge_idx ON question_knowledge (knowledge_id);

-- ---------------------------------------------------------------------------
-- Practice & review
-- ---------------------------------------------------------------------------

CREATE TABLE practice_sessions (
  id              UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id        UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('daily', 'custom')),
  target_count    INTEGER NOT NULL CHECK (target_count BETWEEN 1 AND 50),
  filter_snapshot JSON NOT NULL DEFAULT '{}',
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed', 'abandoned')),
  created_at      TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at      TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ended_at        TIMESTAMP,
  version         INTEGER NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id)
);
CREATE UNIQUE INDEX practice_sessions_one_open_key ON practice_sessions (owner_id) WHERE status IN ('active', 'paused');
CREATE INDEX practice_sessions_owner_created_idx ON practice_sessions (owner_id, created_at DESC);

CREATE TABLE practice_session_items (
  id          UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id    UUID NOT NULL,
  session_id  UUID NOT NULL,
  question_id UUID NOT NULL,
  position    INTEGER NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'rated', 'skipped', 'unavailable')),
  rating      TEXT CHECK (rating IN ('again', 'hard', 'good')),
  updated_at  TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (owner_id, id),
  UNIQUE (session_id, position),
  UNIQUE (session_id, question_id),
  FOREIGN KEY (owner_id, session_id) REFERENCES practice_sessions (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX practice_session_items_question_idx ON practice_session_items (question_id);

CREATE TABLE review_states (
  question_id      UUID PRIMARY KEY NOT NULL,
  owner_id         UUID NOT NULL,
  last_rating      TEXT CHECK (last_rating IN ('again', 'hard', 'good')),
  familiar_streak  INTEGER NOT NULL DEFAULT 0 CHECK (familiar_streak >= 0),
  review_count     INTEGER NOT NULL DEFAULT 0 CHECK (review_count >= 0),
  last_reviewed_at TIMESTAMP,
  due_at           TIMESTAMP,
  stability        REAL,
  memory_difficulty REAL,
  version          INTEGER NOT NULL DEFAULT 1,
  updated_at       TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX review_states_owner_due_idx ON review_states (owner_id, due_at);

CREATE TABLE review_logs (
  id                UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id          UUID NOT NULL,
  question_id       UUID NOT NULL,
  rating            TEXT NOT NULL CHECK (rating IN ('again', 'hard', 'good')),
  reviewed_at       TIMESTAMP NOT NULL,
  previous_due_at   TIMESTAMP,
  next_due_at       TIMESTAMP NOT NULL,
  interval_seconds  INTEGER NOT NULL CHECK (interval_seconds BETWEEN 1 AND 2147483647),
  familiar_streak   INTEGER NOT NULL CHECK (familiar_streak >= 0),
  was_new           BOOLEAN NOT NULL,
  algorithm_version TEXT NOT NULL,
  request_id        UUID NOT NULL,
  session_item_id   UUID REFERENCES practice_session_items (id) ON DELETE SET NULL,
  source            TEXT NOT NULL DEFAULT 'practice' CHECK (source IN ('practice', 'offline', 'interview')),
  stability         REAL,
  memory_difficulty REAL,
  UNIQUE (owner_id, request_id),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX review_logs_session_item_key ON review_logs (session_item_id) WHERE session_item_id IS NOT NULL;
CREATE INDEX review_logs_owner_reviewed_idx ON review_logs (owner_id, reviewed_at DESC);
CREATE INDEX review_logs_question_idx ON review_logs (question_id, reviewed_at DESC);

CREATE TABLE review_reset_events (
  id             UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id       UUID NOT NULL,
  question_id    UUID NOT NULL,
  reset_at       TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  previous_state JSON NOT NULL DEFAULT '{}',
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX review_reset_events_question_idx ON review_reset_events (question_id, reset_at DESC);

-- ---------------------------------------------------------------------------
-- Import jobs
-- ---------------------------------------------------------------------------

CREATE TABLE import_jobs (
  id          UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  request_id  UUID NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('questions_csv', 'questions_xlsx', 'knowledge_md', 'knowledge_batch', 'backup_restore', 'backup_merge', 'offline_sync')),
  file_name   TEXT,
  file_digest TEXT,
  result      JSON NOT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (owner_id, request_id)
);

-- ---------------------------------------------------------------------------
-- Authentication extras: GitHub accounts and the shared login throttle
-- ---------------------------------------------------------------------------

CREATE TABLE oauth_accounts (
  id               UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  user_id          UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  provider         TEXT NOT NULL CHECK (provider IN ('github')),
  provider_user_id TEXT NOT NULL CHECK (length(provider_user_id) BETWEEN 1 AND 100),
  login            TEXT CHECK (login IS NULL OR length(login) <= 100),
  email            TEXT CHECK (email IS NULL OR length(email) <= 320),
  created_at       TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_login_at    TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (provider, provider_user_id),
  UNIQUE (user_id, provider)
);

CREATE TABLE login_attempts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  key_hash     TEXT NOT NULL,
  attempted_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX login_attempts_key_idx ON login_attempts (key_hash, attempted_at);

-- ---------------------------------------------------------------------------
-- Knowledge review cards
-- ---------------------------------------------------------------------------

CREATE TABLE knowledge_review_states (
  knowledge_id      UUID PRIMARY KEY NOT NULL,
  owner_id          UUID NOT NULL,
  last_rating       TEXT CHECK (last_rating IN ('again', 'hard', 'good')),
  familiar_streak   INTEGER NOT NULL DEFAULT 0 CHECK (familiar_streak >= 0),
  review_count      INTEGER NOT NULL DEFAULT 0 CHECK (review_count >= 0),
  last_reviewed_at  TIMESTAMP,
  due_at            TIMESTAMP,
  stability         REAL,
  memory_difficulty REAL,
  version           INTEGER NOT NULL DEFAULT 1,
  updated_at        TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id, knowledge_id) REFERENCES knowledge_items (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX knowledge_review_states_owner_due_idx ON knowledge_review_states (owner_id, due_at);

CREATE TABLE knowledge_review_logs (
  id                UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id          UUID NOT NULL,
  knowledge_id      UUID NOT NULL,
  rating            TEXT NOT NULL CHECK (rating IN ('again', 'hard', 'good')),
  reviewed_at       TIMESTAMP NOT NULL,
  next_due_at       TIMESTAMP NOT NULL,
  interval_seconds  INTEGER NOT NULL CHECK (interval_seconds BETWEEN 1 AND 2147483647),
  was_new           BOOLEAN NOT NULL,
  algorithm_version TEXT NOT NULL,
  request_id        UUID NOT NULL,
  UNIQUE (owner_id, request_id),
  FOREIGN KEY (owner_id, knowledge_id) REFERENCES knowledge_items (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX knowledge_review_logs_owner_idx ON knowledge_review_logs (owner_id, reviewed_at DESC);

-- ---------------------------------------------------------------------------
-- Attachments and offline packs
-- ---------------------------------------------------------------------------

CREATE TABLE attachments (
  id         UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('image', 'audio')),
  mime       TEXT NOT NULL CHECK (length(mime) <= 100),
  byte_size  INTEGER NOT NULL CHECK (byte_size > 0),
  sha256     TEXT NOT NULL,
  file_name  TEXT CHECK (file_name IS NULL OR length(file_name) <= 255),
  data       BLOB NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (owner_id, id),
  UNIQUE (owner_id, sha256)
);
CREATE INDEX attachments_owner_created_idx ON attachments (owner_id, created_at DESC);

CREATE TABLE offline_packs (
  id             UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id       UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name           TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  question_count INTEGER NOT NULL CHECK (question_count >= 0),
  filter         JSON NOT NULL DEFAULT '{}',
  created_at     TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (owner_id, id)
);

-- ---------------------------------------------------------------------------
-- Study plans
-- ---------------------------------------------------------------------------

CREATE TABLE study_plans (
  id          UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  target_role TEXT NOT NULL DEFAULT '' CHECK (length(target_role) <= 60),
  target_date TEXT CHECK (target_date IS NULL OR target_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  daily_goal  INTEGER NOT NULL DEFAULT 10 CHECK (daily_goal BETWEEN 1 AND 100),
  notes       TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at  TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  version     INTEGER NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id)
);

CREATE TABLE study_plan_topics (
  owner_id UUID NOT NULL,
  plan_id  UUID NOT NULL,
  topic_id UUID NOT NULL,
  PRIMARY KEY (plan_id, topic_id),
  FOREIGN KEY (owner_id, plan_id) REFERENCES study_plans (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, topic_id) REFERENCES topics (owner_id, id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- AI drafts and mock interviews
-- ---------------------------------------------------------------------------

CREATE TABLE ai_drafts (
  id                 UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id           UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind               TEXT NOT NULL CHECK (kind IN ('split', 'classify', 'followup')),
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'discarded')),
  title              TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  source_question_id UUID,
  payload            JSON NOT NULL,
  model              TEXT NOT NULL CHECK (length(model) <= 100),
  created_at         TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at         TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  version            INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX ai_drafts_owner_status_idx ON ai_drafts (owner_id, status, created_at DESC);

CREATE TABLE interview_sessions (
  id                   UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id             UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title                TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 100),
  mode                 TEXT NOT NULL CHECK (mode IN ('voice', 'text')),
  seconds_per_question INTEGER CHECK (seconds_per_question IS NULL OR seconds_per_question BETWEEN 30 AND 1800),
  status               TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'abandoned')),
  created_at           TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ended_at             TIMESTAMP,
  UNIQUE (owner_id, id)
);
CREATE INDEX interview_sessions_owner_idx ON interview_sessions (owner_id, created_at DESC);

CREATE TABLE interview_answers (
  id                  UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id            UUID NOT NULL,
  session_id          UUID NOT NULL,
  question_id         UUID NOT NULL,
  position            INTEGER NOT NULL,
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'answered', 'skipped')),
  audio_attachment_id UUID REFERENCES attachments (id) ON DELETE SET NULL,
  transcript          TEXT NOT NULL DEFAULT '' CHECK (length(transcript) <= 20000),
  duration_ms         INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  rating              TEXT CHECK (rating IN ('again', 'hard', 'good')),
  answered_at         TIMESTAMP,
  rated_at            TIMESTAMP,
  UNIQUE (session_id, position),
  FOREIGN KEY (owner_id, session_id) REFERENCES interview_sessions (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- Shared & collaborative banks (access is checked in src/features/banks; see the PostgreSQL
-- migration for the equivalent row level security policies)
-- ---------------------------------------------------------------------------

CREATE TABLE banks (
  id           UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name         TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  description  TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  share_token  TEXT UNIQUE CHECK (share_token IS NULL OR length(share_token) BETWEEN 16 AND 64),
  invite_token TEXT UNIQUE CHECK (invite_token IS NULL OR length(invite_token) BETWEEN 16 AND 64),
  created_at   TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at   TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  version      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE bank_members (
  bank_id   UUID NOT NULL REFERENCES banks (id) ON DELETE CASCADE,
  user_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role      TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  joined_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (bank_id, user_id)
);
CREATE INDEX bank_members_user_idx ON bank_members (user_id);

CREATE TABLE bank_questions (
  id            UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  bank_id       UUID NOT NULL REFERENCES banks (id) ON DELETE CASCADE,
  prompt        TEXT NOT NULL CHECK (length(trim(prompt)) BETWEEN 1 AND 10000),
  key_points_md TEXT NOT NULL DEFAULT '' CHECK (length(key_points_md) <= 100000),
  answer_md     TEXT NOT NULL CHECK (length(trim(answer_md)) BETWEEN 1 AND 100000),
  pitfalls_md   TEXT NOT NULL DEFAULT '' CHECK (length(pitfalls_md) <= 100000),
  difficulty    TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  topic_name    TEXT NOT NULL DEFAULT '' CHECK (length(topic_name) <= 50),
  tag_names     JSON NOT NULL DEFAULT '[]',
  created_by    UUID REFERENCES users (id) ON DELETE SET NULL,
  updated_by    UUID REFERENCES users (id) ON DELETE SET NULL,
  archived_at   TIMESTAMP,
  created_at    TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  version       INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX bank_questions_bank_idx ON bank_questions (bank_id, updated_at DESC);

CREATE TABLE bank_subscriptions (
  id             UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id       UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- No foreign key: deleting a bank must not cascade into other users' rows (owner write
  -- guards); subscriptions to a deleted bank are ignored and removed on the subscriber's side.
  bank_id        UUID NOT NULL,
  created_at     TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_synced_at TIMESTAMP,
  UNIQUE (owner_id, bank_id)
);

-- ---------------------------------------------------------------------------
-- Same-owner references (PostgreSQL uses composite foreign keys for these)
-- ---------------------------------------------------------------------------

CREATE TRIGGER questions_topic_owner BEFORE INSERT ON questions
WHEN NEW.topic_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM topics WHERE id = NEW.topic_id AND owner_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: topic of another owner'); END;
CREATE TRIGGER questions_topic_owner_upd BEFORE UPDATE OF topic_id, owner_id ON questions
WHEN NEW.topic_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM topics WHERE id = NEW.topic_id AND owner_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: topic of another owner'); END;
CREATE TRIGGER knowledge_topic_owner BEFORE INSERT ON knowledge_items
WHEN NEW.topic_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM topics WHERE id = NEW.topic_id AND owner_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: topic of another owner'); END;
CREATE TRIGGER knowledge_topic_owner_upd BEFORE UPDATE OF topic_id, owner_id ON knowledge_items
WHEN NEW.topic_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM topics WHERE id = NEW.topic_id AND owner_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: topic of another owner'); END;
CREATE TRIGGER review_logs_item_owner BEFORE INSERT ON review_logs
WHEN NEW.session_item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM practice_session_items WHERE id = NEW.session_item_id AND owner_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: session item of another owner'); END;
CREATE TRIGGER interview_audio_owner BEFORE INSERT ON interview_answers
WHEN NEW.audio_attachment_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM attachments WHERE id = NEW.audio_attachment_id AND owner_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: attachment of another owner'); END;
CREATE TRIGGER interview_audio_owner_upd BEFORE UPDATE OF audio_attachment_id ON interview_answers
WHEN NEW.audio_attachment_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM attachments WHERE id = NEW.audio_attachment_id AND owner_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: attachment of another owner'); END;

-- ---------------------------------------------------------------------------
-- Owner write guards (generated; one set per user-owned table)
-- ---------------------------------------------------------------------------
CREATE TRIGGER profiles_owner_ins BEFORE INSERT ON profiles
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: profiles'); END;
CREATE TRIGGER profiles_owner_upd BEFORE UPDATE ON profiles
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: profiles'); END;
CREATE TRIGGER profiles_owner_del BEFORE DELETE ON profiles
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: profiles'); END;

CREATE TRIGGER topics_owner_ins BEFORE INSERT ON topics
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: topics'); END;
CREATE TRIGGER topics_owner_upd BEFORE UPDATE ON topics
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: topics'); END;
CREATE TRIGGER topics_owner_del BEFORE DELETE ON topics
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: topics'); END;

CREATE TRIGGER tags_owner_ins BEFORE INSERT ON tags
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: tags'); END;
CREATE TRIGGER tags_owner_upd BEFORE UPDATE ON tags
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: tags'); END;
CREATE TRIGGER tags_owner_del BEFORE DELETE ON tags
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: tags'); END;

CREATE TRIGGER questions_owner_ins BEFORE INSERT ON questions
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: questions'); END;
CREATE TRIGGER questions_owner_upd BEFORE UPDATE ON questions
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: questions'); END;
CREATE TRIGGER questions_owner_del BEFORE DELETE ON questions
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: questions'); END;

CREATE TRIGGER knowledge_items_owner_ins BEFORE INSERT ON knowledge_items
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_items'); END;
CREATE TRIGGER knowledge_items_owner_upd BEFORE UPDATE ON knowledge_items
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_items'); END;
CREATE TRIGGER knowledge_items_owner_del BEFORE DELETE ON knowledge_items
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_items'); END;

CREATE TRIGGER question_tags_owner_ins BEFORE INSERT ON question_tags
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: question_tags'); END;
CREATE TRIGGER question_tags_owner_upd BEFORE UPDATE ON question_tags
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: question_tags'); END;
CREATE TRIGGER question_tags_owner_del BEFORE DELETE ON question_tags
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: question_tags'); END;

CREATE TRIGGER knowledge_tags_owner_ins BEFORE INSERT ON knowledge_tags
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_tags'); END;
CREATE TRIGGER knowledge_tags_owner_upd BEFORE UPDATE ON knowledge_tags
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_tags'); END;
CREATE TRIGGER knowledge_tags_owner_del BEFORE DELETE ON knowledge_tags
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_tags'); END;

CREATE TRIGGER question_knowledge_owner_ins BEFORE INSERT ON question_knowledge
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: question_knowledge'); END;
CREATE TRIGGER question_knowledge_owner_upd BEFORE UPDATE ON question_knowledge
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: question_knowledge'); END;
CREATE TRIGGER question_knowledge_owner_del BEFORE DELETE ON question_knowledge
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: question_knowledge'); END;

CREATE TRIGGER practice_sessions_owner_ins BEFORE INSERT ON practice_sessions
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: practice_sessions'); END;
CREATE TRIGGER practice_sessions_owner_upd BEFORE UPDATE ON practice_sessions
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: practice_sessions'); END;
CREATE TRIGGER practice_sessions_owner_del BEFORE DELETE ON practice_sessions
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: practice_sessions'); END;

CREATE TRIGGER practice_session_items_owner_ins BEFORE INSERT ON practice_session_items
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: practice_session_items'); END;
CREATE TRIGGER practice_session_items_owner_upd BEFORE UPDATE ON practice_session_items
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: practice_session_items'); END;
CREATE TRIGGER practice_session_items_owner_del BEFORE DELETE ON practice_session_items
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: practice_session_items'); END;

CREATE TRIGGER review_states_owner_ins BEFORE INSERT ON review_states
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: review_states'); END;
CREATE TRIGGER review_states_owner_upd BEFORE UPDATE ON review_states
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: review_states'); END;
CREATE TRIGGER review_states_owner_del BEFORE DELETE ON review_states
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: review_states'); END;

CREATE TRIGGER review_logs_owner_ins BEFORE INSERT ON review_logs
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: review_logs'); END;
CREATE TRIGGER review_logs_owner_upd BEFORE UPDATE ON review_logs
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: review_logs'); END;
CREATE TRIGGER review_logs_owner_del BEFORE DELETE ON review_logs
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: review_logs'); END;

CREATE TRIGGER review_reset_events_owner_ins BEFORE INSERT ON review_reset_events
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: review_reset_events'); END;
CREATE TRIGGER review_reset_events_owner_upd BEFORE UPDATE ON review_reset_events
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: review_reset_events'); END;
CREATE TRIGGER review_reset_events_owner_del BEFORE DELETE ON review_reset_events
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: review_reset_events'); END;

CREATE TRIGGER import_jobs_owner_ins BEFORE INSERT ON import_jobs
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: import_jobs'); END;
CREATE TRIGGER import_jobs_owner_upd BEFORE UPDATE ON import_jobs
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: import_jobs'); END;
CREATE TRIGGER import_jobs_owner_del BEFORE DELETE ON import_jobs
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: import_jobs'); END;

CREATE TRIGGER knowledge_review_states_owner_ins BEFORE INSERT ON knowledge_review_states
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_review_states'); END;
CREATE TRIGGER knowledge_review_states_owner_upd BEFORE UPDATE ON knowledge_review_states
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_review_states'); END;
CREATE TRIGGER knowledge_review_states_owner_del BEFORE DELETE ON knowledge_review_states
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_review_states'); END;

CREATE TRIGGER knowledge_review_logs_owner_ins BEFORE INSERT ON knowledge_review_logs
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_review_logs'); END;
CREATE TRIGGER knowledge_review_logs_owner_upd BEFORE UPDATE ON knowledge_review_logs
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_review_logs'); END;
CREATE TRIGGER knowledge_review_logs_owner_del BEFORE DELETE ON knowledge_review_logs
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: knowledge_review_logs'); END;

CREATE TRIGGER attachments_owner_ins BEFORE INSERT ON attachments
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: attachments'); END;
CREATE TRIGGER attachments_owner_upd BEFORE UPDATE ON attachments
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: attachments'); END;
CREATE TRIGGER attachments_owner_del BEFORE DELETE ON attachments
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: attachments'); END;

CREATE TRIGGER offline_packs_owner_ins BEFORE INSERT ON offline_packs
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: offline_packs'); END;
CREATE TRIGGER offline_packs_owner_upd BEFORE UPDATE ON offline_packs
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: offline_packs'); END;
CREATE TRIGGER offline_packs_owner_del BEFORE DELETE ON offline_packs
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: offline_packs'); END;

CREATE TRIGGER study_plans_owner_ins BEFORE INSERT ON study_plans
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: study_plans'); END;
CREATE TRIGGER study_plans_owner_upd BEFORE UPDATE ON study_plans
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: study_plans'); END;
CREATE TRIGGER study_plans_owner_del BEFORE DELETE ON study_plans
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: study_plans'); END;

CREATE TRIGGER study_plan_topics_owner_ins BEFORE INSERT ON study_plan_topics
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: study_plan_topics'); END;
CREATE TRIGGER study_plan_topics_owner_upd BEFORE UPDATE ON study_plan_topics
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: study_plan_topics'); END;
CREATE TRIGGER study_plan_topics_owner_del BEFORE DELETE ON study_plan_topics
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: study_plan_topics'); END;

CREATE TRIGGER ai_drafts_owner_ins BEFORE INSERT ON ai_drafts
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: ai_drafts'); END;
CREATE TRIGGER ai_drafts_owner_upd BEFORE UPDATE ON ai_drafts
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: ai_drafts'); END;
CREATE TRIGGER ai_drafts_owner_del BEFORE DELETE ON ai_drafts
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: ai_drafts'); END;

CREATE TRIGGER interview_sessions_owner_ins BEFORE INSERT ON interview_sessions
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: interview_sessions'); END;
CREATE TRIGGER interview_sessions_owner_upd BEFORE UPDATE ON interview_sessions
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: interview_sessions'); END;
CREATE TRIGGER interview_sessions_owner_del BEFORE DELETE ON interview_sessions
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: interview_sessions'); END;

CREATE TRIGGER interview_answers_owner_ins BEFORE INSERT ON interview_answers
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: interview_answers'); END;
CREATE TRIGGER interview_answers_owner_upd BEFORE UPDATE ON interview_answers
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: interview_answers'); END;
CREATE TRIGGER interview_answers_owner_del BEFORE DELETE ON interview_answers
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: interview_answers'); END;

CREATE TRIGGER bank_subscriptions_owner_ins BEFORE INSERT ON bank_subscriptions
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: bank_subscriptions'); END;
CREATE TRIGGER bank_subscriptions_owner_upd BEFORE UPDATE ON bank_subscriptions
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: bank_subscriptions'); END;
CREATE TRIGGER bank_subscriptions_owner_del BEFORE DELETE ON bank_subscriptions
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: bank_subscriptions'); END;

