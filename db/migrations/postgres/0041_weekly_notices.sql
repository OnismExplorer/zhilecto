-- 小组周报 and 每周挑战提醒 (src/features/engagement/weekly.ts), each can be turned off.
--   group_digest_week: the Monday (local) of the last digest sent.
--   challenge_reminded: "<challenge week>:<stage>" of the last reminder (1 = new week, 2 = last day).
ALTER TABLE profiles ADD COLUMN group_digest_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE profiles ADD COLUMN group_digest_week text CHECK (group_digest_week IS NULL OR char_length(group_digest_week) = 10);
ALTER TABLE profiles ADD COLUMN challenge_reminder_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE profiles ADD COLUMN challenge_reminded text CHECK (challenge_reminded IS NULL OR char_length(challenge_reminded) <= 20);
