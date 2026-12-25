-- 简历深挖 (src/features/resume): résumés as text with the projects found in them, and the
-- conversations in which an AI interviewer digs into one project. A conversation keeps the text it
-- is about (material), so it stands on its own when the résumé is changed or deleted.
CREATE TABLE resumes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  content    text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 20000),
  projects   jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, id)
);

CREATE TABLE resume_talks (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  resume_id  uuid REFERENCES resumes (id) ON DELETE SET NULL,
  job_id     uuid REFERENCES job_applications (id) ON DELETE SET NULL,
  title      text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  material   text NOT NULL CHECK (char_length(material) <= 8000),
  depth      integer NOT NULL CHECK (depth BETWEEN 1 AND 20),
  turns      jsonb NOT NULL DEFAULT '[]',
  report     jsonb,
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz,
  UNIQUE (owner_id, id)
);
CREATE INDEX resume_talks_owner_idx ON resume_talks (owner_id, created_at DESC);
CREATE INDEX resume_talks_resume_idx ON resume_talks (resume_id);
CREATE INDEX resume_talks_job_idx ON resume_talks (job_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['resumes', 'resume_talks'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_isolation ON %I USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO zhilecto_app', t);
  END LOOP;
END $$;
