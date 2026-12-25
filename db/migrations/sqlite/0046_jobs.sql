-- Mirrors db/migrations/postgres/0050_jobs.sql.
CREATE TABLE job_applications (
  id         UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  company    TEXT NOT NULL CHECK (length(trim(company)) BETWEEN 1 AND 80),
  role       TEXT NOT NULL DEFAULT '' CHECK (length(role) <= 80),
  stage      TEXT NOT NULL DEFAULT 'applied' CHECK (stage IN ('wish', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn')),
  applied_on TEXT CHECK (applied_on IS NULL OR applied_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  link       TEXT NOT NULL DEFAULT '' CHECK (length(link) <= 1000),
  place      TEXT NOT NULL DEFAULT '' CHECK (length(place) <= 60),
  salary     TEXT NOT NULL DEFAULT '' CHECK (length(salary) <= 60),
  jd         TEXT NOT NULL DEFAULT '' CHECK (length(jd) <= 8000),
  notes      TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  plan_id    UUID REFERENCES study_plans (id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  version    INTEGER NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id)
);
CREATE INDEX job_applications_plan_idx ON job_applications (plan_id);

CREATE TABLE job_rounds (
  id           UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id     UUID NOT NULL,
  job_id       UUID NOT NULL,
  name         TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 40),
  starts_at    TIMESTAMP,
  minutes      INTEGER NOT NULL DEFAULT 60 CHECK (minutes BETWEEN 5 AND 600),
  mode         TEXT NOT NULL DEFAULT 'online' CHECK (mode IN ('online', 'onsite', 'phone', 'written')),
  place        TEXT NOT NULL DEFAULT '' CHECK (length(place) <= 500),
  note         TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  outcome      TEXT NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending', 'passed', 'failed', 'cancelled')),
  -- 1: the reminder of the day before is out (or not needed); 2: the one of the last hour, too.
  reminded     INTEGER NOT NULL DEFAULT 0 CHECK (reminded BETWEEN 0 AND 2),
  reviewed_at  TIMESTAMP,
  review_note  TEXT NOT NULL DEFAULT '' CHECK (length(review_note) <= 1000),
  question_ids JSON NOT NULL DEFAULT '[]',
  created_at   TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at   TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id, job_id) REFERENCES job_applications (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX job_rounds_job_idx ON job_rounds (owner_id, job_id);
CREATE INDEX job_rounds_time_idx ON job_rounds (owner_id, starts_at);

CREATE TRIGGER job_applications_owner_ins BEFORE INSERT ON job_applications
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: job_applications'); END;
CREATE TRIGGER job_applications_owner_upd BEFORE UPDATE ON job_applications
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: job_applications'); END;
CREATE TRIGGER job_applications_owner_del BEFORE DELETE ON job_applications
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: job_applications'); END;

CREATE TRIGGER job_rounds_owner_ins BEFORE INSERT ON job_rounds
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: job_rounds'); END;
CREATE TRIGGER job_rounds_owner_upd BEFORE UPDATE ON job_rounds
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: job_rounds'); END;
CREATE TRIGGER job_rounds_owner_del BEFORE DELETE ON job_rounds
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: job_rounds'); END;
