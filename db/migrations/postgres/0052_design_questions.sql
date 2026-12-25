-- Question type 系统设计题 (design): answered on a board of components and connections, assessed
-- against the key points. The answer key holds the reference board.
ALTER TABLE questions DROP CONSTRAINT IF EXISTS questions_type_check;
ALTER TABLE questions ADD CONSTRAINT questions_type_check
  CHECK (type IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding', 'ordering', 'output', 'design'));
ALTER TABLE bank_questions DROP CONSTRAINT IF EXISTS bank_questions_type_check;
ALTER TABLE bank_questions ADD CONSTRAINT bank_questions_type_check
  CHECK (type IN ('essay', 'single', 'multiple', 'judge', 'blank', 'coding', 'ordering', 'output', 'design'));
