-- Mirrors db/migrations/postgres/0041_weekly_notices.sql.
ALTER TABLE profiles ADD COLUMN group_digest_enabled BOOLEAN NOT NULL DEFAULT 1;
ALTER TABLE profiles ADD COLUMN group_digest_week TEXT CHECK (group_digest_week IS NULL OR length(group_digest_week) = 10);
ALTER TABLE profiles ADD COLUMN challenge_reminder_enabled BOOLEAN NOT NULL DEFAULT 1;
ALTER TABLE profiles ADD COLUMN challenge_reminded TEXT CHECK (challenge_reminded IS NULL OR length(challenge_reminded) <= 20);
