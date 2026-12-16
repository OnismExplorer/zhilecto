-- Mirrors db/migrations/postgres/0025_admin_console.sql.
ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN invite_id UUID;

CREATE TABLE admin_audit_log (
  id           UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  actor_id     UUID REFERENCES users (id) ON DELETE SET NULL,
  actor_label  TEXT NOT NULL CHECK (length(actor_label) <= 320),
  action       TEXT NOT NULL CHECK (length(action) BETWEEN 1 AND 40),
  target_id    UUID,
  target_label TEXT NOT NULL DEFAULT '' CHECK (length(target_label) <= 320),
  detail       JSON,
  created_at   TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX admin_audit_log_created_idx ON admin_audit_log (created_at DESC);
CREATE INDEX admin_audit_log_target_idx ON admin_audit_log (target_id, created_at DESC);

CREATE TABLE invites (
  id         UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  token_hash TEXT NOT NULL UNIQUE,
  note       TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 100),
  max_uses   INTEGER NOT NULL CHECK (max_uses BETWEEN 1 AND 1000),
  uses       INTEGER NOT NULL DEFAULT 0 CHECK (uses >= 0),
  expires_at TIMESTAMP NOT NULL,
  revoked_at TIMESTAMP,
  created_by UUID REFERENCES users (id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE announcements (
  id         UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
  body       TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 500),
  tone       TEXT NOT NULL DEFAULT 'info' CHECK (tone IN ('info', 'success', 'warning')),
  starts_at  TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ends_at    TIMESTAMP,
  created_by UUID REFERENCES users (id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX announcements_window_idx ON announcements (starts_at, ends_at);

CREATE TABLE announcement_dismissals (
  owner_id        UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  announcement_id UUID NOT NULL REFERENCES announcements (id) ON DELETE CASCADE,
  dismissed_at    TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (owner_id, announcement_id)
);

CREATE TABLE notifications (
  id         UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (length(kind) BETWEEN 1 AND 40),
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  body       TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 500),
  href       TEXT CHECK (href IS NULL OR length(href) <= 300),
  read_at    TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX notifications_owner_idx ON notifications (owner_id, created_at DESC);

CREATE TABLE achievements (
  owner_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  code        TEXT NOT NULL CHECK (length(code) BETWEEN 1 AND 40),
  unlocked_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (owner_id, code)
);

CREATE TABLE login_events (
  id         UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  method     TEXT NOT NULL CHECK (method IN ('password', 'github', 'wechat', 'register', 'invite', 'miniprogram')),
  success    BOOLEAN NOT NULL,
  ip         TEXT CHECK (ip IS NULL OR length(ip) <= 64),
  user_agent TEXT CHECK (user_agent IS NULL OR length(user_agent) <= 300),
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX login_events_user_idx ON login_events (user_id, created_at DESC);

CREATE TABLE user_avatars (
  user_id    UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  mime       TEXT NOT NULL CHECK (mime IN ('image/webp', 'image/jpeg', 'image/png')),
  data       BLOB NOT NULL,
  byte_size  INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 524288),
  updated_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TRIGGER announcement_dismissals_owner_ins BEFORE INSERT ON announcement_dismissals
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: announcement_dismissals'); END;
CREATE TRIGGER announcement_dismissals_owner_upd BEFORE UPDATE ON announcement_dismissals
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: announcement_dismissals'); END;
CREATE TRIGGER announcement_dismissals_owner_del BEFORE DELETE ON announcement_dismissals
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: announcement_dismissals'); END;

CREATE TRIGGER notifications_owner_ins BEFORE INSERT ON notifications
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: notifications'); END;
CREATE TRIGGER notifications_owner_upd BEFORE UPDATE ON notifications
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: notifications'); END;
CREATE TRIGGER notifications_owner_del BEFORE DELETE ON notifications
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: notifications'); END;

CREATE TRIGGER achievements_owner_ins BEFORE INSERT ON achievements
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: achievements'); END;
CREATE TRIGGER achievements_owner_upd BEFORE UPDATE ON achievements
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: achievements'); END;
CREATE TRIGGER achievements_owner_del BEFORE DELETE ON achievements
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: achievements'); END;
