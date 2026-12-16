-- Mirrors db/migrations/postgres/0026_mail_auth.sql.
CREATE TABLE password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TIMESTAMP NOT NULL
);
CREATE INDEX password_resets_user_idx ON password_resets (user_id);

CREATE TABLE pending_signups (
  id            TEXT PRIMARY KEY CHECK (length(id) BETWEEN 16 AND 64),
  token_hash    TEXT NOT NULL UNIQUE,
  email         TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 320),
  password_hash TEXT NOT NULL,
  display_name  TEXT CHECK (display_name IS NULL OR length(display_name) <= 50),
  invite_token  TEXT CHECK (invite_token IS NULL OR length(invite_token) <= 64),
  next_path     TEXT CHECK (next_path IS NULL OR length(next_path) <= 500),
  created_at    TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at    TIMESTAMP NOT NULL
);
CREATE INDEX pending_signups_email_idx ON pending_signups (email);
CREATE INDEX pending_signups_expires_idx ON pending_signups (expires_at);
