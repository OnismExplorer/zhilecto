-- Mirrors db/migrations/postgres/0027_server_errors.sql.
CREATE TABLE server_errors (
  id          UUID PRIMARY KEY NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('server', 'csp')),
  digest      TEXT CHECK (digest IS NULL OR length(digest) <= 64),
  message     TEXT NOT NULL CHECK (length(message) <= 2000),
  detail      TEXT CHECK (detail IS NULL OR length(detail) <= 20000),
  path        TEXT CHECK (path IS NULL OR length(path) <= 2000),
  method      TEXT CHECK (method IS NULL OR length(method) <= 10),
  route       TEXT CHECK (route IS NULL OR length(route) <= 300),
  occurred_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX server_errors_occurred_idx ON server_errors (occurred_at DESC);
CREATE INDEX server_errors_digest_idx ON server_errors (digest);
