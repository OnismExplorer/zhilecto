-- Mirrors db/migrations/postgres/0017_official_banks.sql (access rules are enforced in
-- src/features/banks/service.ts on SQLite).

ALTER TABLE banks ADD COLUMN official BOOLEAN NOT NULL DEFAULT 0;
ALTER TABLE banks ADD COLUMN category TEXT NOT NULL DEFAULT '' CHECK (length(category) <= 20);
CREATE INDEX banks_official_idx ON banks (category, updated_at DESC) WHERE official = 1;
