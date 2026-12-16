-- Share cards: a snapshot of a result (a week of study, a practice session, an exam) that its
-- owner chose to share. The public page /c/<token> reads it without an account; nothing but the
-- snapshot is exposed. The owner can stop sharing at any time (revoked_at).
CREATE TABLE share_cards (
  token      text PRIMARY KEY CHECK (char_length(token) BETWEEN 16 AND 64),
  owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('weekly', 'practice', 'exam')),
  -- What it is about (week start, session or exam id): one card per thing, reused when shared again.
  ref_id     text NOT NULL CHECK (char_length(ref_id) BETWEEN 1 AND 64),
  data       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX share_cards_ref_key ON share_cards (owner_id, kind, ref_id);

CREATE OR REPLACE FUNCTION app.current_card_token() RETURNS text
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.card_token', true), '') $$;
GRANT EXECUTE ON FUNCTION app.current_card_token() TO zhilecto_app;

ALTER TABLE share_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE share_cards FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON share_cards USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id());
CREATE POLICY share_cards_public ON share_cards FOR SELECT USING (token = app.current_card_token() AND revoked_at IS NULL);
GRANT SELECT, INSERT, UPDATE, DELETE ON share_cards TO zhilecto_app;
