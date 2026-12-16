-- What the points shop adds to 今日 (the colour of the glass of time, the kind of plant the 拾光日历
-- grows) and the first-run guides the account has seen or skipped (comma-separated ids).
ALTER TABLE profiles
  ADD COLUMN glass_skin text NOT NULL DEFAULT '' CHECK (char_length(glass_skin) <= 40),
  ADD COLUMN plant_kind text NOT NULL DEFAULT '' CHECK (char_length(plant_kind) <= 40),
  ADD COLUMN tours_seen text NOT NULL DEFAULT '' CHECK (char_length(tours_seen) <= 400);

-- A month of the 拾光日历 can be shared as a card (拾光花园).
ALTER TABLE share_cards DROP CONSTRAINT share_cards_kind_check;
ALTER TABLE share_cards ADD CONSTRAINT share_cards_kind_check CHECK (kind IN ('weekly', 'practice', 'exam', 'recap', 'garden'));

-- Accounts from before the first-run guides do not get them (they can ask for them in settings).
UPDATE profiles SET tours_seen = '*';
