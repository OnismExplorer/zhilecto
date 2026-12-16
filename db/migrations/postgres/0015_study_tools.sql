-- Nested topics, personal notes on questions, saved free-practice setups and AI reviews of wrong answers.

-- A topic can sit under another one (前端 → React → Hooks). Filtering by a topic includes its subtopics.
ALTER TABLE topics ADD COLUMN parent_id uuid;
ALTER TABLE topics ADD CONSTRAINT topics_parent_fk FOREIGN KEY (owner_id, parent_id) REFERENCES topics (owner_id, id) ON DELETE SET NULL (parent_id);
ALTER TABLE topics ADD CONSTRAINT topics_parent_not_self CHECK (parent_id IS NULL OR parent_id <> id);
CREATE INDEX topics_parent_idx ON topics (owner_id, parent_id) WHERE parent_id IS NOT NULL;

-- My own notes on a question (understanding, traps), kept apart from the reference answer and "我的回答".
CREATE TABLE question_notes (
  owner_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  question_id uuid NOT NULL,
  body_md     text NOT NULL CHECK (char_length(body_md) <= 20000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (question_id),
  FOREIGN KEY (owner_id, question_id) REFERENCES questions (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX question_notes_owner_idx ON question_notes (owner_id, updated_at DESC);

ALTER TABLE question_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE question_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON question_notes USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON question_notes TO zhilecto_app;

-- Named free-practice setups (types, topic, tag, difficulty, count, order …), at most 12.
ALTER TABLE profiles ADD COLUMN practice_presets jsonb NOT NULL DEFAULT '[]'::jsonb;

-- AI analysis of why an answer was wrong (practice).
ALTER TABLE practice_session_items ADD COLUMN ai_review jsonb;
