-- AI follow-ups in mock interviews: after an answer, an AI interviewer may ask up to two
-- follow-up questions based on it, then sums up how the question went.
ALTER TABLE interview_sessions ADD COLUMN ai_followups boolean NOT NULL DEFAULT false;
-- [{ prompt, remark, answer, status: pending | answered | skipped }]
ALTER TABLE interview_answers ADD COLUMN followups jsonb NOT NULL DEFAULT '[]'::jsonb;
-- { summary, strengths[], gaps[], suggested: again | hard | good }
ALTER TABLE interview_answers ADD COLUMN ai_feedback jsonb;
