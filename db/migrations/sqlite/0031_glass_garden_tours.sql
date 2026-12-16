-- Mirrors db/migrations/postgres/0034_glass_garden_tours.sql.
ALTER TABLE profiles ADD COLUMN glass_skin TEXT NOT NULL DEFAULT '' CHECK (length(glass_skin) <= 40);
ALTER TABLE profiles ADD COLUMN plant_kind TEXT NOT NULL DEFAULT '' CHECK (length(plant_kind) <= 40);
ALTER TABLE profiles ADD COLUMN tours_seen TEXT NOT NULL DEFAULT '' CHECK (length(tours_seen) <= 400);

-- SQLite cannot alter a CHECK constraint: the kind column is replaced (its index first), as in
-- 0021_recap_cards.sql.
DROP INDEX share_cards_ref_key;
ALTER TABLE share_cards ADD COLUMN kind_next TEXT NOT NULL DEFAULT 'weekly' CHECK (kind_next IN ('weekly', 'practice', 'exam', 'recap', 'garden'));
UPDATE share_cards SET kind_next = kind;
ALTER TABLE share_cards DROP COLUMN kind;
ALTER TABLE share_cards RENAME COLUMN kind_next TO kind;
CREATE UNIQUE INDEX share_cards_ref_key ON share_cards (owner_id, kind, ref_id);

UPDATE profiles SET tours_seen = '*';
