-- Mirrors db/migrations/postgres/0033_two_factor.sql.
CREATE TABLE user_totp (
  user_id    UUID PRIMARY KEY NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  secret     TEXT NOT NULL CHECK (length(secret) <= 300),
  enabled_at TIMESTAMP,
  last_step  INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE user_recovery_codes (
  user_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL CHECK (length(code_hash) = 64),
  used_at   TIMESTAMP,
  PRIMARY KEY (user_id, code_hash)
);

CREATE TABLE login_challenges (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  method     TEXT NOT NULL CHECK (method IN ('password', 'github')),
  next       TEXT CHECK (next IS NULL OR length(next) <= 500),
  attempts   INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TIMESTAMP NOT NULL
);
CREATE INDEX login_challenges_expires_idx ON login_challenges (expires_at);
CREATE INDEX login_challenges_user_idx ON login_challenges (user_id);
