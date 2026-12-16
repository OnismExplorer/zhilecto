-- 面试复盘 (src/features/plans/retro.ts): after a plan's interview date, how it went and what
-- was asked (the questions themselves go into the library). review_outcome NULL: not reviewed.
ALTER TABLE study_plans ADD COLUMN review_outcome text CHECK (review_outcome IS NULL OR review_outcome IN ('passed', 'waiting', 'failed', 'private', 'skipped'));
ALTER TABLE study_plans ADD COLUMN review_note text NOT NULL DEFAULT '' CHECK (char_length(review_note) <= 1000);
ALTER TABLE study_plans ADD COLUMN reviewed_at timestamptz;
