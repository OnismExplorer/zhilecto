-- 每周挑战 (src/features/challenges): the same few questions for everyone each week (Monday,
-- Asia/Shanghai), drawn from the official banks — all of them (track '') or one direction
-- (track = the banks' category). One attempt per week and track, answered as a timed exam.
-- Results are compared only as "ahead of x % of participants"; no ranking is stored or shown.
-- Access is checked by the application, like the study groups.
--   weekly_challenges.question_ids: bank question ids, comma-separated, in paper order.
--   challenge_entries.counted: answered in its own week (a 补做 later is not compared).
CREATE TABLE weekly_challenges (
  week         text NOT NULL CHECK (week ~ '^\d{4}-\d{2}-\d{2}$'),
  track        text NOT NULL CHECK (char_length(track) <= 20),
  question_ids text NOT NULL CHECK (char_length(question_ids) BETWEEN 36 AND 2000),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (week, track)
);

CREATE TABLE challenge_entries (
  week         text NOT NULL,
  track        text NOT NULL,
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  exam_id      uuid NOT NULL,
  counted      boolean NOT NULL,
  started_at   timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  correct      integer CHECK (correct IS NULL OR correct >= 0),
  total        integer CHECK (total IS NULL OR total >= 0),
  elapsed_ms   bigint CHECK (elapsed_ms IS NULL OR elapsed_ms >= 0),
  PRIMARY KEY (week, track, user_id),
  FOREIGN KEY (week, track) REFERENCES weekly_challenges (week, track) ON DELETE CASCADE
);
CREATE INDEX challenge_entries_user_idx ON challenge_entries (user_id, week DESC);
CREATE INDEX challenge_entries_exam_idx ON challenge_entries (exam_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON weekly_challenges, challenge_entries TO zhilecto_app;
