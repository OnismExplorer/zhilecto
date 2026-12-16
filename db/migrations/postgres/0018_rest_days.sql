-- 休息卡: a weekly card that covers a missed day so a streak survives it (src/features/engagement/streak.ts).
ALTER TABLE profiles ADD COLUMN rest_cards integer NOT NULL DEFAULT 0 CHECK (rest_cards BETWEEN 0 AND 5);
-- Monday (local) of the week whose card was granted.
ALTER TABLE profiles ADD COLUMN rest_granted_week text CHECK (rest_granted_week IS NULL OR rest_granted_week ~ '^\d{4}-\d{2}-\d{2}$');

-- Days covered by a card (local dates). Not part of backups: like the activity table, streaks
-- follow from the restored logs.
CREATE TABLE rest_days (
  owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  day        text NOT NULL CHECK (day ~ '^\d{4}-\d{2}-\d{2}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, day)
);

ALTER TABLE rest_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE rest_days FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON rest_days USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON rest_days TO zhilecto_app;
