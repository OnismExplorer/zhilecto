-- Mirrors db/migrations/postgres/0019_share_cards.sql (the public read is done by token in
-- src/features/share/service.ts).
CREATE TABLE share_cards (
  token      TEXT PRIMARY KEY CHECK (length(token) BETWEEN 16 AND 64),
  owner_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('weekly', 'practice', 'exam')),
  ref_id     TEXT NOT NULL CHECK (length(ref_id) BETWEEN 1 AND 64),
  data       JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revoked_at TIMESTAMP
);
CREATE UNIQUE INDEX share_cards_ref_key ON share_cards (owner_id, kind, ref_id);

CREATE TRIGGER share_cards_owner_ins BEFORE INSERT ON share_cards
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: share_cards'); END;
CREATE TRIGGER share_cards_owner_upd BEFORE UPDATE ON share_cards
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: share_cards'); END;
CREATE TRIGGER share_cards_owner_del BEFORE DELETE ON share_cards
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: share_cards'); END;
