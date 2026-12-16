-- Mirrors db/migrations/postgres/0036_sprint_winback.sql.
ALTER TABLE profiles ADD COLUMN winback_enabled BOOLEAN NOT NULL DEFAULT 1;
ALTER TABLE profiles ADD COLUMN winback_stage INTEGER NOT NULL DEFAULT 0 CHECK (winback_stage BETWEEN 0 AND 3);
ALTER TABLE profiles ADD COLUMN winback_for TEXT CHECK (winback_for IS NULL OR length(winback_for) = 10);
