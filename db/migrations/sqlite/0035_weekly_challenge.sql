-- Mirrors db/migrations/postgres/0038_weekly_challenge.sql.
CREATE TABLE weekly_challenges (
  week         TEXT NOT NULL CHECK (week GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  track        TEXT NOT NULL CHECK (length(track) <= 20),
  question_ids TEXT NOT NULL CHECK (length(question_ids) BETWEEN 36 AND 2000),
  created_at   TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (week, track)
);

CREATE TABLE challenge_entries (
  week         TEXT NOT NULL,
  track        TEXT NOT NULL,
  user_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  exam_id      UUID NOT NULL,
  counted      BOOLEAN NOT NULL,
  started_at   TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  submitted_at TIMESTAMP,
  correct      INTEGER CHECK (correct IS NULL OR correct >= 0),
  total        INTEGER CHECK (total IS NULL OR total >= 0),
  elapsed_ms   INTEGER CHECK (elapsed_ms IS NULL OR elapsed_ms >= 0),
  PRIMARY KEY (week, track, user_id),
  FOREIGN KEY (week, track) REFERENCES weekly_challenges (week, track) ON DELETE CASCADE
);
CREATE INDEX challenge_entries_user_idx ON challenge_entries (user_id, week DESC);
CREATE INDEX challenge_entries_exam_idx ON challenge_entries (exam_id);
