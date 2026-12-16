-- Mirrors db/migrations/postgres/0023_auth_handoffs.sql.
CREATE TABLE auth_handoffs (
  token_hash TEXT PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  purpose    TEXT NOT NULL CHECK (purpose IN ('native', 'web')),
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TIMESTAMP NOT NULL
);
CREATE INDEX auth_handoffs_expires_idx ON auth_handoffs (expires_at);
