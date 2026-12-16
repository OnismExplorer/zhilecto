-- 唤回提醒 (src/features/engagement/winback.ts): after 3, 7 and 14 days away, at most one message
-- each, then nothing until the next study. winback_for is the last study day the messages were
-- about (YYYY-MM-DD in the user's time zone); a newer study day starts the count again.
ALTER TABLE profiles ADD COLUMN winback_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE profiles ADD COLUMN winback_stage integer NOT NULL DEFAULT 0 CHECK (winback_stage BETWEEN 0 AND 3);
ALTER TABLE profiles ADD COLUMN winback_for text CHECK (winback_for IS NULL OR char_length(winback_for) = 10);
