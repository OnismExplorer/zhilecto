-- Question types, exams, wrong-answer book, practice timing and per-item answers.

-- ---------------------------------------------------------------------------
-- Question types: essay (默认问答), single / multiple choice, judge (true/false), blank (fill in),
-- coding. Choice options and the answer key are JSON; answer_md stays the explanation.
-- ---------------------------------------------------------------------------
ALTER TABLE questions
  ADD COLUMN type text NOT NULL DEFAULT 'essay' CHECK (type IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding')),
  ADD COLUMN options jsonb,
  ADD COLUMN answer_key jsonb;
CREATE INDEX questions_owner_type_idx ON questions (owner_id, type);

ALTER TABLE bank_questions
  ADD COLUMN type text NOT NULL DEFAULT 'essay' CHECK (type IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding')),
  ADD COLUMN options jsonb,
  ADD COLUMN answer_key jsonb;

-- ---------------------------------------------------------------------------
-- Practice: what was answered, whether it was right, how long the session took
-- ---------------------------------------------------------------------------
ALTER TABLE practice_sessions ADD COLUMN elapsed_ms bigint NOT NULL DEFAULT 0 CHECK (elapsed_ms >= 0);
ALTER TABLE practice_session_items
  ADD COLUMN option_order jsonb,
  ADD COLUMN response jsonb,
  ADD COLUMN is_correct boolean,
  ADD COLUMN score double precision CHECK (score IS NULL OR (score >= 0 AND score <= 1)),
  ADD COLUMN ai_feedback jsonb;

-- ---------------------------------------------------------------------------
-- Exams: answers are kept hidden until submission (or the deadline)
-- ---------------------------------------------------------------------------
CREATE TABLE exams (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title            text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  config           jsonb NOT NULL DEFAULT '{}'::jsonb,
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 60 AND 6 * 3600),
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'submitted')),
  started_at       timestamptz NOT NULL DEFAULT now(),
  deadline_at      timestamptz,
  submitted_at     timestamptz,
  auto_submitted   boolean NOT NULL DEFAULT false,
  elapsed_ms       bigint CHECK (elapsed_ms IS NULL OR elapsed_ms >= 0),
  UNIQUE (owner_id, id)
);
CREATE INDEX exams_owner_started_idx ON exams (owner_id, started_at DESC);

CREATE TABLE exam_items (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid NOT NULL,
  exam_id      uuid NOT NULL,
  question_id  uuid NOT NULL,
  position     integer NOT NULL,
  option_order jsonb,
  response     jsonb,
  flagged      boolean NOT NULL DEFAULT false,
  is_correct   boolean,
  score        double precision CHECK (score IS NULL OR (score >= 0 AND score <= 1)),
  self_rating  text CHECK (self_rating IN ('again', 'hard', 'good')),
  ai_feedback  jsonb,
  answered_at  timestamptz,
  UNIQUE (exam_id, position),
  UNIQUE (exam_id, question_id),
  FOREIGN KEY (owner_id, exam_id) REFERENCES exams (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- Wrong-answer book: questions answered wrongly (practice or exam) until answered right twice in a row
-- ---------------------------------------------------------------------------
CREATE TABLE wrong_book (
  question_id    uuid PRIMARY KEY,
  owner_id       uuid NOT NULL,
  wrong_count    integer NOT NULL DEFAULT 1 CHECK (wrong_count >= 0),
  correct_streak integer NOT NULL DEFAULT 0 CHECK (correct_streak >= 0),
  last_source    text NOT NULL CHECK (last_source IN ('practice', 'exam')),
  added_at       timestamptz NOT NULL DEFAULT now(),
  last_wrong_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at    timestamptz,
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX wrong_book_owner_idx ON wrong_book (owner_id, resolved_at, last_wrong_at DESC);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['exams', 'exam_items', 'wrong_book'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY owner_isolation ON %I USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id())',
      t
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO zhilecto_app', t);
  END LOOP;
END $$;
