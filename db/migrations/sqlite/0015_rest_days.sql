-- Mirrors db/migrations/postgres/0018_rest_days.sql.
ALTER TABLE profiles ADD COLUMN rest_cards INTEGER NOT NULL DEFAULT 0 CHECK (rest_cards BETWEEN 0 AND 5);
ALTER TABLE profiles ADD COLUMN rest_granted_week TEXT CHECK (rest_granted_week IS NULL OR rest_granted_week GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');

CREATE TABLE rest_days (
  owner_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  day        TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (owner_id, day)
);

CREATE TRIGGER rest_days_owner_ins BEFORE INSERT ON rest_days
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: rest_days'); END;
CREATE TRIGGER rest_days_owner_upd BEFORE UPDATE ON rest_days
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: rest_days'); END;
CREATE TRIGGER rest_days_owner_del BEFORE DELETE ON rest_days
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: rest_days'); END;
