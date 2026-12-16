-- The administration console (/admin) and the account pages around it.
--
-- System tables (no owner): the audit log and invites are read and written by administrators
-- on the schema-owner connection only (the app role signs up through an invite, so it may read
-- invites and count a use); announcements are read by everyone. Login events, devices (sessions)
-- and avatars belong to the authentication tables the app role reaches with explicit user
-- filters, like auth_sessions. Notifications, dismissed announcements and achievements are
-- owned rows behind row level security.

-- An administrator's reset: the next sign-in must choose a new password first.
ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;
-- The invite an account signed up with (kept when the invite is deleted).
ALTER TABLE users ADD COLUMN invite_id uuid;
GRANT UPDATE (must_change_password) ON users TO zhilecto_app;
GRANT INSERT (invite_id) ON users TO zhilecto_app;

CREATE TABLE admin_audit_log (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id     uuid REFERENCES users (id) ON DELETE SET NULL,
  -- Who and what, as they were: the log stays readable after accounts are deleted.
  actor_label  text NOT NULL CHECK (char_length(actor_label) <= 320),
  action       text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 40),
  target_id    uuid,
  target_label text NOT NULL DEFAULT '' CHECK (char_length(target_label) <= 320),
  detail       jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_log_created_idx ON admin_audit_log (created_at DESC);
CREATE INDEX admin_audit_log_target_idx ON admin_audit_log (target_id, created_at DESC);

CREATE TABLE invites (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  note       text NOT NULL DEFAULT '' CHECK (char_length(note) <= 100),
  max_uses   integer NOT NULL CHECK (max_uses BETWEEN 1 AND 1000),
  uses       integer NOT NULL DEFAULT 0 CHECK (uses >= 0),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE (uses) ON invites TO zhilecto_app;

CREATE TABLE announcements (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title      text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 60),
  body       text NOT NULL DEFAULT '' CHECK (char_length(body) <= 500),
  tone       text NOT NULL DEFAULT 'info' CHECK (tone IN ('info', 'success', 'warning')),
  starts_at  timestamptz NOT NULL DEFAULT now(),
  ends_at    timestamptz,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX announcements_window_idx ON announcements (starts_at, ends_at);
GRANT SELECT ON announcements TO zhilecto_app;

CREATE TABLE announcement_dismissals (
  owner_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  announcement_id uuid NOT NULL REFERENCES announcements (id) ON DELETE CASCADE,
  dismissed_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, announcement_id)
);

CREATE TABLE notifications (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (char_length(kind) BETWEEN 1 AND 40),
  title      text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body       text NOT NULL DEFAULT '' CHECK (char_length(body) <= 500),
  href       text CHECK (href IS NULL OR char_length(href) <= 300),
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_owner_idx ON notifications (owner_id, created_at DESC);

CREATE TABLE achievements (
  owner_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  code        text NOT NULL CHECK (char_length(code) BETWEEN 1 AND 40),
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, code)
);

CREATE TABLE login_events (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  method     text NOT NULL CHECK (method IN ('password', 'github', 'wechat', 'register', 'invite', 'miniprogram')),
  success    boolean NOT NULL,
  ip         text CHECK (ip IS NULL OR char_length(ip) <= 64),
  user_agent text CHECK (user_agent IS NULL OR char_length(user_agent) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_events_user_idx ON login_events (user_id, created_at DESC);
GRANT SELECT, INSERT, DELETE ON login_events TO zhilecto_app;

CREATE TABLE user_avatars (
  user_id    uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  mime       text NOT NULL CHECK (mime IN ('image/webp', 'image/jpeg', 'image/png')),
  data       bytea NOT NULL,
  byte_size  integer NOT NULL CHECK (byte_size BETWEEN 1 AND 524288),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON user_avatars TO zhilecto_app;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['announcement_dismissals', 'notifications', 'achievements'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_isolation ON %I USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO zhilecto_app', t);
  END LOOP;
END $$;
