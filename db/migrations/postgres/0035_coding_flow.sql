-- Question types: 排序题 (ordering: put the items in order) and 代码输出题 (output: predict what a
-- snippet prints; the answer is what it really printed when the author ran it).
ALTER TABLE questions DROP CONSTRAINT IF EXISTS questions_type_check;
ALTER TABLE questions ADD CONSTRAINT questions_type_check
  CHECK (type IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding', 'ordering', 'output'));
ALTER TABLE bank_questions DROP CONSTRAINT IF EXISTS bank_questions_type_check;
ALTER TABLE bank_questions ADD CONSTRAINT bank_questions_type_check
  CHECK (type IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding', 'ordering', 'output'));

-- How a coding answer in an exam was judged: verdict, cases passed, where (judge service or the
-- learner's browser) and the first public sample it failed, shown on the result page.
ALTER TABLE exam_items ADD COLUMN judge_result jsonb;
