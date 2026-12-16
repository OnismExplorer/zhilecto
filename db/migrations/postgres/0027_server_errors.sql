-- Errors the server caught while answering a request (instrumentation.ts → onRequestError), and
-- Content Security Policy violations reported by browsers (/api/csp-report). Read in 管理后台 →
-- 错误日志; the digest is the 错误编号 shown on the error page. Kept 30 days. Written and read only
-- through the owner connection (withAdmin), never by the application role.
CREATE TABLE server_errors (
  id          uuid PRIMARY KEY,
  kind        text NOT NULL CHECK (kind IN ('server', 'csp')),
  digest      text CHECK (digest IS NULL OR char_length(digest) <= 64),
  message     text NOT NULL CHECK (char_length(message) <= 2000),
  detail      text CHECK (detail IS NULL OR char_length(detail) <= 20000),
  path        text CHECK (path IS NULL OR char_length(path) <= 2000),
  method      text CHECK (method IS NULL OR char_length(method) <= 10),
  route       text CHECK (route IS NULL OR char_length(route) <= 300),
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX server_errors_occurred_idx ON server_errors (occurred_at DESC);
CREATE INDEX server_errors_digest_idx ON server_errors (digest);
