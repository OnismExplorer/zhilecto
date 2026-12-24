-- 日历订阅: {key, reviews, plans, challenge, time, alarm}; null while there is no feed. The feed's
-- address carries `key` and a signature, so a new key makes the old address stop working.
ALTER TABLE profiles ADD COLUMN calendar jsonb;
