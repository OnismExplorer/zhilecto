-- Mirrors db/migrations/postgres/0029_email_changes.sql.
CREATE TABLE email_changes (
  token_hash TEXT PRIMARY KEY,
  user_id    UUID NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE,
  new_email  TEXT NOT NULL CHECK (length(new_email) BETWEEN 3 AND 320),
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TIMESTAMP NOT NULL
);
CREATE INDEX email_changes_expires_idx ON email_changes (expires_at);
