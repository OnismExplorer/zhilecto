ALTER TABLE questions ADD COLUMN title text NOT NULL DEFAULT '' CHECK(length(title)<=200);
ALTER TABLE questions ADD COLUMN judge_cases jsonb NOT NULL DEFAULT '[]';
