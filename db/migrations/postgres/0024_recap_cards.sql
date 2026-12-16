-- 学习回顾 (a month or a year of study) can be shared as a card too.
ALTER TABLE share_cards DROP CONSTRAINT share_cards_kind_check;
ALTER TABLE share_cards ADD CONSTRAINT share_cards_kind_check CHECK (kind IN ('weekly', 'practice', 'exam', 'recap'));
