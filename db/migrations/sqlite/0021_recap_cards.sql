-- Mirrors db/migrations/postgres/0024_recap_cards.sql. SQLite cannot alter a CHECK constraint, so
-- the column is replaced (its index first). The default only lets the column be added to existing
-- rows; every insert names its kind.
DROP INDEX share_cards_ref_key;
ALTER TABLE share_cards ADD COLUMN kind_next TEXT NOT NULL DEFAULT 'weekly' CHECK (kind_next IN ('weekly', 'practice', 'exam', 'recap'));
UPDATE share_cards SET kind_next = kind;
ALTER TABLE share_cards DROP COLUMN kind;
ALTER TABLE share_cards RENAME COLUMN kind_next TO kind;
CREATE UNIQUE INDEX share_cards_ref_key ON share_cards (owner_id, kind, ref_id);
