-- Every submission of a coding answer (practice): language, code and the judge's verdict.

CREATE TABLE code_submissions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  question_id     uuid NOT NULL,
  session_item_id uuid,
  language        text NOT NULL CHECK (length(language) BETWEEN 1 AND 20),
  code            text NOT NULL CHECK (length(code) <= 100000),
  verdict         text NOT NULL CHECK (verdict IN ('AC', 'WA', 'CE', 'RE', 'TLE', 'OLE')),
  passed          integer NOT NULL CHECK (passed >= 0),
  total           integer NOT NULL CHECK (total > 0 AND passed <= total),
  -- 'server': the judge service; 'browser': run on the learner's device (self-reported).
  -- 1, 2, … within the session item (orders the history; timestamps can tie).
  attempt         integer NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  judged_by       text NOT NULL CHECK (judged_by IN ('server', 'browser')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, session_item_id) REFERENCES practice_session_items (owner_id, id) ON DELETE SET NULL (session_item_id)
);
CREATE INDEX code_submissions_question_idx ON code_submissions (owner_id, question_id, created_at DESC);
CREATE INDEX code_submissions_item_idx ON code_submissions (session_item_id) WHERE session_item_id IS NOT NULL;

ALTER TABLE code_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE code_submissions FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON code_submissions USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON code_submissions TO zhilecto_app;
