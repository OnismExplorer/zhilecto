-- Two-step verification (TOTP, chosen by each account). Authentication tables: the app role
-- reaches them with explicit user filters, like auth_sessions.
--   user_totp: the authenticator secret (encrypted by the application). enabled_at is NULL while
--     the account is still setting it up; last_step is the last time step accepted, so a code is
--     never accepted twice.
--   user_recovery_codes: one-time codes for when the authenticator is lost (hashes only).
--   login_challenges: a sign-in that passed its first step (password, GitHub) and waits for the
--     code; the browser holds the token in a short-lived cookie.
CREATE TABLE user_totp (
  user_id    uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  secret     text NOT NULL CHECK (char_length(secret) <= 300),
  enabled_at timestamptz,
  last_step  bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON user_totp TO zhilecto_app;

CREATE TABLE user_recovery_codes (
  user_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  code_hash text NOT NULL CHECK (char_length(code_hash) = 64),
  used_at   timestamptz,
  PRIMARY KEY (user_id, code_hash)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON user_recovery_codes TO zhilecto_app;

CREATE TABLE login_challenges (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  method     text NOT NULL CHECK (method IN ('password', 'github')),
  next       text CHECK (next IS NULL OR char_length(next) <= 500),
  attempts   integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX login_challenges_expires_idx ON login_challenges (expires_at);
CREATE INDEX login_challenges_user_idx ON login_challenges (user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON login_challenges TO zhilecto_app;
