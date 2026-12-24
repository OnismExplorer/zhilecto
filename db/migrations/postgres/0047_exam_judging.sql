-- An exam is closed as soon as it is handed in; the judge service goes over its coding answers
-- afterwards. `judging`: how far it is, with the time of its last sign of life (null: not at work).
-- `judging_seen_at`: when a page last asked, so that nobody is notified of what they are watching.
ALTER TABLE exams ADD COLUMN judging jsonb;
ALTER TABLE exams ADD COLUMN judging_seen_at timestamptz;
