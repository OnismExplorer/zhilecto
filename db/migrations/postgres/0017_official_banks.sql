-- Official banks: question banks curated by administrators and listed for everyone (the
-- 题库广场 and the first-run setup). Any signed-in user can read one and join it as a viewer
-- (subscribing copies its questions into their own library and keeps them up to date). Viewers
-- of an official bank never see each other; only its owner and editors are listed.

ALTER TABLE banks ADD COLUMN official boolean NOT NULL DEFAULT false;
-- Direction shown in the catalogue and the first-run setup (前端 / 后端 / 计算机基础 …).
ALTER TABLE banks ADD COLUMN category text NOT NULL DEFAULT '' CHECK (char_length(category) <= 20);
CREATE INDEX banks_official_idx ON banks (category, updated_at DESC) WHERE official;

CREATE OR REPLACE FUNCTION app.bank_official(p_bank uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM banks WHERE id = p_bank AND official) AND app.current_user_id() IS NOT NULL
$$;
CREATE OR REPLACE FUNCTION app.is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM system_administrators a JOIN users u ON u.id = a.user_id
    WHERE a.user_id = app.current_user_id() AND u.disabled_at IS NULL
  )
$$;
GRANT EXECUTE ON FUNCTION app.bank_official(uuid), app.is_admin() TO zhilecto_app;

-- Only an administrator can make a bank official (or change an official bank's direction).
CREATE OR REPLACE FUNCTION app.banks_official_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'zhilecto_app'
     AND (NEW.official OR (TG_OP = 'UPDATE' AND OLD.official))
     AND (TG_OP = 'INSERT' OR NEW.official IS DISTINCT FROM OLD.official OR NEW.category IS DISTINCT FROM OLD.category)
     AND NOT app.is_admin() THEN
    RAISE EXCEPTION 'only an administrator can manage official banks' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER banks_official_guard BEFORE INSERT OR UPDATE ON banks
FOR EACH ROW EXECUTE FUNCTION app.banks_official_guard();

DROP POLICY bank_read ON banks;
CREATE POLICY bank_read ON banks FOR SELECT USING (
  owner_id = app.current_user_id() OR app.bank_role(id) IS NOT NULL OR app.bank_shared(id) OR app.bank_invited(id)
  OR (official AND app.current_user_id() IS NOT NULL)
);

DROP POLICY bank_questions_read ON bank_questions;
CREATE POLICY bank_questions_read ON bank_questions FOR SELECT USING (
  app.bank_role(bank_id) IS NOT NULL OR app.bank_shared(bank_id) OR app.bank_official(bank_id)
);

-- Members of an ordinary bank see each other; in an official bank a viewer sees only the
-- owner, the editors and themselves (so does anyone signed in, which resolves the images of an
-- official bank's questions before joining it).
DROP POLICY bank_members_read ON bank_members;
CREATE POLICY bank_members_read ON bank_members FOR SELECT USING (
  user_id = app.current_user_id()
  OR app.bank_role(bank_id) IN ('owner', 'editor')
  OR ((app.bank_role(bank_id) IS NOT NULL OR app.bank_shared(bank_id)) AND NOT app.bank_official(bank_id))
  OR (role IN ('owner', 'editor') AND (app.bank_official(bank_id) OR app.bank_shared(bank_id)))
);

DROP POLICY bank_members_insert ON bank_members;
CREATE POLICY bank_members_insert ON bank_members FOR INSERT WITH CHECK (
  app.bank_owned(bank_id)
  OR (user_id = app.current_user_id() AND role IN ('editor', 'viewer') AND app.bank_invited(bank_id))
  OR (user_id = app.current_user_id() AND role = 'viewer' AND (app.bank_shared(bank_id) OR app.bank_official(bank_id)))
);
