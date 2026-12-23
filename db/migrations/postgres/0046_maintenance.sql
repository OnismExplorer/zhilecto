-- When 维护模式 ends, exams under way get the time it took back (their start and deadline move).
-- Row level security is forced on exams even for the schema owner, so that one transaction asks for
-- it (app.exam_clock); see features/system/maintenance.ts.
CREATE POLICY exam_clock_read ON exams FOR SELECT TO CURRENT_USER USING (current_setting('app.exam_clock', true) = 'on');
CREATE POLICY exam_clock_move ON exams FOR UPDATE TO CURRENT_USER
  USING (current_setting('app.exam_clock', true) = 'on') WITH CHECK (current_setting('app.exam_clock', true) = 'on');
