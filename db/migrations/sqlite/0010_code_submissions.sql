-- Mirrors db/migrations/postgres/0013_code_submissions.sql.

CREATE TABLE code_submissions (
  id              UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id        UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  question_id     UUID NOT NULL,
  session_item_id UUID REFERENCES practice_session_items (id) ON DELETE SET NULL,
  language        TEXT NOT NULL CHECK (length(language) BETWEEN 1 AND 20),
  code            TEXT NOT NULL CHECK (length(code) <= 100000),
  verdict         TEXT NOT NULL CHECK (verdict IN ('AC', 'WA', 'CE', 'RE', 'TLE', 'OLE')),
  passed          INTEGER NOT NULL CHECK (passed >= 0),
  total           INTEGER NOT NULL CHECK (total > 0 AND passed <= total),
  -- 1, 2, … within the session item (orders the history; timestamps can tie).
  attempt         INTEGER NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  judged_by       TEXT NOT NULL CHECK (judged_by IN ('server', 'browser')),
  created_at      TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX code_submissions_question_idx ON code_submissions (owner_id, question_id, created_at DESC);
CREATE INDEX code_submissions_item_idx ON code_submissions (session_item_id) WHERE session_item_id IS NOT NULL;

CREATE TRIGGER code_submissions_item_owner BEFORE INSERT ON code_submissions
WHEN NEW.session_item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM practice_session_items WHERE id = NEW.session_item_id AND owner_id = NEW.owner_id)
BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed: session item of another owner'); END;

CREATE TRIGGER code_submissions_owner_ins BEFORE INSERT ON code_submissions
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: code_submissions'); END;
CREATE TRIGGER code_submissions_owner_upd BEFORE UPDATE ON code_submissions
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: code_submissions'); END;
CREATE TRIGGER code_submissions_owner_del BEFORE DELETE ON code_submissions
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: code_submissions'); END;
