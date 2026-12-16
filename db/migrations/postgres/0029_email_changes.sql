-- Changing (or, for a GitHub account with a placeholder address, adding) the account's email.
-- The new address must be confirmed from a link sent to it (24 hours); only the link's hash is
-- stored. One change waits per account: asking again replaces it.
CREATE TABLE email_changes (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE,
  new_email  text NOT NULL CHECK (char_length(new_email) BETWEEN 3 AND 320),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX email_changes_expires_idx ON email_changes (expires_at);
-- UPDATE: confirming locks the row (SELECT … FOR UPDATE) before deleting it.
GRANT SELECT, INSERT, UPDATE, DELETE ON email_changes TO zhilecto_app;
GRANT UPDATE (email) ON users TO zhilecto_app;
