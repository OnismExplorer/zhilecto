-- How long the learner worked on the question up to this submission (visible time, adding up over
-- the attempts of one practice item); null for submissions made before this was recorded.
ALTER TABLE code_submissions ADD COLUMN spent_ms integer CHECK (spent_ms >= 0);
CREATE INDEX code_submissions_recent_idx ON code_submissions (owner_id, created_at DESC);
