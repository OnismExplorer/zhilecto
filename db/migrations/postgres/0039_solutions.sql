-- 题解区 (src/features/solutions) and its moderation (src/lib/moderation).
--   community_settings: off until an administrator turns it on (after the filing, security
--     assessment and real-name requirements are met); extra sites links may point to.
--   solution_posts: one per author and official bank question; anonymous by default. status:
--     pending (先审后发: a first post, or words held for review), published, hidden (reported
--     or taken down), rejected.
--   moderation_terms: the administrators' words, added to the built-in ones.
--   moderation_log: every refusal, hold, report and decision (kept; 网络安全法 / 生态治理规定
--     require records of what was handled).
-- Access is checked by the application (and by the console's permissions for administrators).
CREATE TABLE community_settings (
  id         integer PRIMARY KEY CHECK (id = 1),
  enabled    boolean NOT NULL DEFAULT false,
  link_allow text NOT NULL DEFAULT '' CHECK (char_length(link_allow) <= 2000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO community_settings (id) VALUES (1);

CREATE TABLE solution_posts (
  id               uuid PRIMARY KEY,
  bank_question_id uuid NOT NULL REFERENCES bank_questions (id) ON DELETE CASCADE,
  author_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body_md          text NOT NULL CHECK (char_length(body_md) BETWEEN 1 AND 5000),
  code             text NOT NULL DEFAULT '' CHECK (char_length(code) <= 20000),
  language         text NOT NULL DEFAULT '' CHECK (char_length(language) <= 20),
  code_key         text NOT NULL DEFAULT '' CHECK (char_length(code_key) <= 64),
  anonymous        boolean NOT NULL DEFAULT true,
  ai_assisted      boolean NOT NULL DEFAULT false,
  status           text NOT NULL CHECK (status IN ('pending', 'published', 'hidden', 'rejected')),
  review_note      text NOT NULL DEFAULT '' CHECK (char_length(review_note) <= 200),
  report_count     integer NOT NULL DEFAULT 0 CHECK (report_count >= 0),
  clear_votes      integer NOT NULL DEFAULT 0 CHECK (clear_votes >= 0),
  clever_votes     integer NOT NULL DEFAULT 0 CHECK (clever_votes >= 0),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bank_question_id, author_id)
);
CREATE INDEX solution_posts_question_idx ON solution_posts (bank_question_id, status);
CREATE INDEX solution_posts_status_idx ON solution_posts (status, updated_at);

CREATE TABLE solution_votes (
  post_id    uuid NOT NULL REFERENCES solution_posts (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('clear', 'clever')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id, kind)
);

CREATE TABLE solution_reports (
  post_id    uuid NOT NULL REFERENCES solution_posts (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  reason     text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE moderation_terms (
  term       text PRIMARY KEY CHECK (char_length(term) BETWEEN 1 AND 50),
  category   text NOT NULL CHECK (char_length(category) BETWEEN 1 AND 20),
  action     text NOT NULL CHECK (action IN ('block', 'mask', 'review')),
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE moderation_log (
  id         uuid PRIMARY KEY,
  user_id    uuid REFERENCES users (id) ON DELETE SET NULL,
  target_id  uuid,
  event      text NOT NULL CHECK (char_length(event) BETWEEN 1 AND 20),
  categories text NOT NULL DEFAULT '' CHECK (char_length(categories) <= 200),
  terms      text NOT NULL DEFAULT '' CHECK (char_length(terms) <= 500),
  excerpt    text NOT NULL DEFAULT '' CHECK (char_length(excerpt) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX moderation_log_created_idx ON moderation_log (created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON community_settings, solution_posts, solution_votes, solution_reports, moderation_terms, moderation_log TO zhilecto_app;
