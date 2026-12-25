-- 求职进度: the jobs someone is applying for, and each one's interview rounds. A job may use a study
-- plan (its target date then follows the next round). Rounds keep their 复盘: how it went and which
-- questions were asked (question_ids; the questions themselves are in the library).
CREATE TABLE job_applications (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  company    text NOT NULL CHECK (char_length(btrim(company)) BETWEEN 1 AND 80),
  role       text NOT NULL DEFAULT '' CHECK (char_length(role) <= 80),
  stage      text NOT NULL DEFAULT 'applied' CHECK (stage IN ('wish', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn')),
  applied_on date,
  link       text NOT NULL DEFAULT '' CHECK (char_length(link) <= 1000),
  place      text NOT NULL DEFAULT '' CHECK (char_length(place) <= 60),
  salary     text NOT NULL DEFAULT '' CHECK (char_length(salary) <= 60),
  jd         text NOT NULL DEFAULT '' CHECK (char_length(jd) <= 8000),
  notes      text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  plan_id    uuid REFERENCES study_plans (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version    integer NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id)
);
CREATE INDEX job_applications_plan_idx ON job_applications (plan_id);

CREATE TABLE job_rounds (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid NOT NULL,
  job_id       uuid NOT NULL,
  name         text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
  starts_at    timestamptz,
  minutes      integer NOT NULL DEFAULT 60 CHECK (minutes BETWEEN 5 AND 600),
  mode         text NOT NULL DEFAULT 'online' CHECK (mode IN ('online', 'onsite', 'phone', 'written')),
  place        text NOT NULL DEFAULT '' CHECK (char_length(place) <= 500),
  note         text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  outcome      text NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending', 'passed', 'failed', 'cancelled')),
  -- 1: the reminder of the day before is out (or not needed); 2: the one of the last hour, too.
  reminded     integer NOT NULL DEFAULT 0 CHECK (reminded BETWEEN 0 AND 2),
  reviewed_at  timestamptz,
  review_note  text NOT NULL DEFAULT '' CHECK (char_length(review_note) <= 1000),
  question_ids jsonb NOT NULL DEFAULT '[]',
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, job_id) REFERENCES job_applications (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX job_rounds_job_idx ON job_rounds (owner_id, job_id);
CREATE INDEX job_rounds_time_idx ON job_rounds (owner_id, starts_at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['job_applications', 'job_rounds'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_isolation ON %I USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO zhilecto_app', t);
  END LOOP;
END $$;
