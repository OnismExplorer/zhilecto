ALTER TABLE questions ADD COLUMN title TEXT NOT NULL DEFAULT '' CHECK(length(title)<=200);
ALTER TABLE questions ADD COLUMN judge_cases JSON NOT NULL DEFAULT '[]';
