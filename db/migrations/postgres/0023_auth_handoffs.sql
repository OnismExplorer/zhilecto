-- One-time tickets that carry a signed-in session between the mini program's native pages
-- and its web-view (the website). A ticket lives for a minute, is stored only as a hash and is
-- deleted when redeemed; redeeming it issues an ordinary session in auth_sessions.
CREATE TABLE auth_handoffs (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- Where the ticket may be redeemed: 'native' (bearer token) or 'web' (browser cookie).
  purpose    text NOT NULL CHECK (purpose IN ('native', 'web')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX auth_handoffs_expires_idx ON auth_handoffs (expires_at);
-- UPDATE: redeeming locks the row (SELECT … FOR UPDATE) before deleting it.
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_handoffs TO zhilecto_app;
