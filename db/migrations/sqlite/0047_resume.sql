-- Mirrors db/migrations/postgres/0051_resume.sql.
CREATE TABLE resumes (
  id         UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name       TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  content    TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 20000),
  projects   JSON NOT NULL DEFAULT '[]',
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (owner_id, id)
);

CREATE TABLE resume_talks (
  id         UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  resume_id  UUID REFERENCES resumes (id) ON DELETE SET NULL,
  job_id     UUID REFERENCES job_applications (id) ON DELETE SET NULL,
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  material   TEXT NOT NULL CHECK (length(material) <= 8000),
  depth      INTEGER NOT NULL CHECK (depth BETWEEN 1 AND 20),
  turns      JSON NOT NULL DEFAULT '[]',
  report     JSON,
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ended_at   TIMESTAMP,
  UNIQUE (owner_id, id)
);
CREATE INDEX resume_talks_owner_idx ON resume_talks (owner_id, created_at DESC);
CREATE INDEX resume_talks_resume_idx ON resume_talks (resume_id);
CREATE INDEX resume_talks_job_idx ON resume_talks (job_id);

CREATE TRIGGER resumes_owner_ins BEFORE INSERT ON resumes
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: resumes'); END;
CREATE TRIGGER resumes_owner_upd BEFORE UPDATE ON resumes
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: resumes'); END;
CREATE TRIGGER resumes_owner_del BEFORE DELETE ON resumes
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: resumes'); END;

CREATE TRIGGER resume_talks_owner_ins BEFORE INSERT ON resume_talks
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: resume_talks'); END;
CREATE TRIGGER resume_talks_owner_upd BEFORE UPDATE ON resume_talks
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: resume_talks'); END;
CREATE TRIGGER resume_talks_owner_del BEFORE DELETE ON resume_talks
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: resume_talks'); END;
