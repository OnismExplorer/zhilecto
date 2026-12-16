-- Question types, exams, wrong-answer book, practice timing and per-item answers
-- (mirrors db/migrations/postgres/0004_question_types_exams.sql).

ALTER TABLE questions ADD COLUMN type TEXT NOT NULL DEFAULT 'essay' CHECK (type IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding'));
ALTER TABLE questions ADD COLUMN options JSON;
ALTER TABLE questions ADD COLUMN answer_key JSON;
CREATE INDEX questions_owner_type_idx ON questions (owner_id, type);

ALTER TABLE bank_questions ADD COLUMN type TEXT NOT NULL DEFAULT 'essay' CHECK (type IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding'));
ALTER TABLE bank_questions ADD COLUMN options JSON;
ALTER TABLE bank_questions ADD COLUMN answer_key JSON;

ALTER TABLE practice_sessions ADD COLUMN elapsed_ms INTEGER NOT NULL DEFAULT 0 CHECK (elapsed_ms >= 0);
ALTER TABLE practice_session_items ADD COLUMN option_order JSON;
ALTER TABLE practice_session_items ADD COLUMN response JSON;
ALTER TABLE practice_session_items ADD COLUMN is_correct BOOLEAN;
ALTER TABLE practice_session_items ADD COLUMN score REAL CHECK (score IS NULL OR (score >= 0 AND score <= 1));
ALTER TABLE practice_session_items ADD COLUMN ai_feedback JSON;

CREATE TABLE exams (
  id               UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id         UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title            TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 100),
  config           JSON NOT NULL DEFAULT '{}',
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 60 AND 21600),
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'submitted')),
  started_at       TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deadline_at      TIMESTAMP,
  submitted_at     TIMESTAMP,
  auto_submitted   BOOLEAN NOT NULL DEFAULT 0,
  elapsed_ms       INTEGER CHECK (elapsed_ms IS NULL OR elapsed_ms >= 0),
  UNIQUE (owner_id, id)
);
CREATE INDEX exams_owner_started_idx ON exams (owner_id, started_at DESC);

CREATE TABLE exam_items (
  id           UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id     UUID NOT NULL,
  exam_id      UUID NOT NULL,
  question_id  UUID NOT NULL,
  position     INTEGER NOT NULL,
  option_order JSON,
  response     JSON,
  flagged      BOOLEAN NOT NULL DEFAULT 0,
  is_correct   BOOLEAN,
  score        REAL CHECK (score IS NULL OR (score >= 0 AND score <= 1)),
  self_rating  TEXT CHECK (self_rating IN ('again', 'hard', 'good')),
  ai_feedback  JSON,
  answered_at  TIMESTAMP,
  UNIQUE (exam_id, position),
  UNIQUE (exam_id, question_id),
  FOREIGN KEY (owner_id, exam_id) REFERENCES exams (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);

CREATE TABLE wrong_book (
  question_id    UUID PRIMARY KEY NOT NULL,
  owner_id       UUID NOT NULL,
  wrong_count    INTEGER NOT NULL DEFAULT 1 CHECK (wrong_count >= 0),
  correct_streak INTEGER NOT NULL DEFAULT 0 CHECK (correct_streak >= 0),
  last_source    TEXT NOT NULL CHECK (last_source IN ('practice', 'exam')),
  added_at       TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_wrong_at  TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_at    TIMESTAMP,
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX wrong_book_owner_idx ON wrong_book (owner_id, resolved_at, last_wrong_at DESC);

-- Owner write guards (see 0001).
CREATE TRIGGER exams_owner_ins BEFORE INSERT ON exams
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: exams'); END;
CREATE TRIGGER exams_owner_upd BEFORE UPDATE ON exams
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: exams'); END;
CREATE TRIGGER exams_owner_del BEFORE DELETE ON exams
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: exams'); END;

CREATE TRIGGER exam_items_owner_ins BEFORE INSERT ON exam_items
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: exam_items'); END;
CREATE TRIGGER exam_items_owner_upd BEFORE UPDATE ON exam_items
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: exam_items'); END;
CREATE TRIGGER exam_items_owner_del BEFORE DELETE ON exam_items
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: exam_items'); END;

CREATE TRIGGER wrong_book_owner_ins BEFORE INSERT ON wrong_book
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: wrong_book'); END;
CREATE TRIGGER wrong_book_owner_upd BEFORE UPDATE ON wrong_book
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: wrong_book'); END;
CREATE TRIGGER wrong_book_owner_del BEFORE DELETE ON wrong_book
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: wrong_book'); END;

