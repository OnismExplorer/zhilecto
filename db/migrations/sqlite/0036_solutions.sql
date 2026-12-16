-- Mirrors db/migrations/postgres/0039_solutions.sql.
CREATE TABLE community_settings (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  enabled    BOOLEAN NOT NULL DEFAULT 0,
  link_allow TEXT NOT NULL DEFAULT '' CHECK (length(link_allow) <= 2000),
  updated_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO community_settings (id) VALUES (1);

CREATE TABLE solution_posts (
  id               UUID PRIMARY KEY NOT NULL,
  bank_question_id UUID NOT NULL REFERENCES bank_questions (id) ON DELETE CASCADE,
  author_id        UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body_md          TEXT NOT NULL CHECK (length(body_md) BETWEEN 1 AND 5000),
  code             TEXT NOT NULL DEFAULT '' CHECK (length(code) <= 20000),
  language         TEXT NOT NULL DEFAULT '' CHECK (length(language) <= 20),
  code_key         TEXT NOT NULL DEFAULT '' CHECK (length(code_key) <= 64),
  anonymous        BOOLEAN NOT NULL DEFAULT 1,
  ai_assisted      BOOLEAN NOT NULL DEFAULT 0,
  status           TEXT NOT NULL CHECK (status IN ('pending', 'published', 'hidden', 'rejected')),
  review_note      TEXT NOT NULL DEFAULT '' CHECK (length(review_note) <= 200),
  report_count     INTEGER NOT NULL DEFAULT 0 CHECK (report_count >= 0),
  clear_votes      INTEGER NOT NULL DEFAULT 0 CHECK (clear_votes >= 0),
  clever_votes     INTEGER NOT NULL DEFAULT 0 CHECK (clever_votes >= 0),
  created_at       TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at       TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (bank_question_id, author_id)
);
CREATE INDEX solution_posts_question_idx ON solution_posts (bank_question_id, status);
CREATE INDEX solution_posts_status_idx ON solution_posts (status, updated_at);

CREATE TABLE solution_votes (
  post_id    UUID NOT NULL REFERENCES solution_posts (id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('clear', 'clever')),
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (post_id, user_id, kind)
);

CREATE TABLE solution_reports (
  post_id    UUID NOT NULL REFERENCES solution_posts (id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  reason     TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 200),
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE moderation_terms (
  term       TEXT PRIMARY KEY NOT NULL CHECK (length(term) BETWEEN 1 AND 50),
  category   TEXT NOT NULL CHECK (length(category) BETWEEN 1 AND 20),
  action     TEXT NOT NULL CHECK (action IN ('block', 'mask', 'review')),
  created_by UUID REFERENCES users (id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE moderation_log (
  id         UUID PRIMARY KEY NOT NULL,
  user_id    UUID REFERENCES users (id) ON DELETE SET NULL,
  target_id  UUID,
  event      TEXT NOT NULL CHECK (length(event) BETWEEN 1 AND 20),
  categories TEXT NOT NULL DEFAULT '' CHECK (length(categories) <= 200),
  terms      TEXT NOT NULL DEFAULT '' CHECK (length(terms) <= 500),
  excerpt    TEXT NOT NULL DEFAULT '' CHECK (length(excerpt) <= 300),
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX moderation_log_created_idx ON moderation_log (created_at DESC);
