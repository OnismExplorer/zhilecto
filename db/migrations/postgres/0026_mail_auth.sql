-- Email for accounts (only when the deployment configures SMTP; see src/lib/mail.ts): password
-- reset links, and confirmation of email sign-ups. Tokens are stored only as hashes.

-- A reset link lives 30 minutes and is spent when the new password is saved. Asking again
-- replaces the earlier link.
CREATE TABLE password_resets (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX password_resets_user_idx ON password_resets (user_id);
-- UPDATE: redeeming locks the row (SELECT … FOR UPDATE) before deleting it.
GRANT SELECT, INSERT, UPDATE, DELETE ON password_resets TO zhilecto_app;

-- A sign-up waiting for its address to be confirmed. The account is created only when the link
-- is opened, so an address typed by someone else never becomes an account. Several may wait for
-- one address (each with its own password); the first confirmed wins and the rest are dropped.
CREATE TABLE pending_signups (
  -- A handle the sign-up page keeps to ask for the message again (it cannot confirm anything).
  id            text PRIMARY KEY CHECK (char_length(id) BETWEEN 16 AND 64),
  token_hash    text NOT NULL UNIQUE,
  email         text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 320),
  password_hash text NOT NULL,
  display_name  text CHECK (display_name IS NULL OR char_length(display_name) <= 50),
  invite_token  text CHECK (invite_token IS NULL OR char_length(invite_token) <= 64),
  next_path     text CHECK (next_path IS NULL OR char_length(next_path) <= 500),
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL
);
CREATE INDEX pending_signups_email_idx ON pending_signups (email);
CREATE INDEX pending_signups_expires_idx ON pending_signups (expires_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON pending_signups TO zhilecto_app;
