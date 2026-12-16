-- Self-service account deletion. The app role cannot delete users; this function deletes only the
-- account of the current transaction user (app.user_id), and all owned data cascades with it.
CREATE OR REPLACE FUNCTION app.delete_current_account() RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app
AS $$
DECLARE
  uid uuid := app.current_user_id();
BEGIN
  IF uid IS NULL THEN
    RETURN false;
  END IF;
  DELETE FROM users WHERE id = uid;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION app.delete_current_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.delete_current_account() TO zhilecto_app;
