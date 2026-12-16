-- Daily goal, streaks and reminders; undo of the last self-rating.

ALTER TABLE profiles ADD COLUMN daily_goal integer NOT NULL DEFAULT 10 CHECK (daily_goal BETWEEN 1 AND 200);
ALTER TABLE profiles ADD COLUMN reminder_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE profiles ADD COLUMN reminder_time text NOT NULL DEFAULT '20:00' CHECK (reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE profiles ADD COLUMN last_reminded_on text CHECK (last_reminded_on IS NULL OR last_reminded_on ~ '^\d{4}-\d{2}-\d{2}$');

-- One row per local day with any learning activity (ratings, knowledge cards, exam answers).
CREATE TABLE activity_days (
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  day      text NOT NULL CHECK (day ~ '^\d{4}-\d{2}-\d{2}$'),
  count    integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (owner_id, day)
);

CREATE TABLE push_subscriptions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  endpoint     text NOT NULL UNIQUE CHECK (length(endpoint) <= 1000),
  user_agent   text NOT NULL DEFAULT '' CHECK (length(user_agent) <= 300),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_sent_at timestamptz,
  failures     integer NOT NULL DEFAULT 0
);
CREATE INDEX push_subscriptions_owner_idx ON push_subscriptions (owner_id);

-- What a rating changed, so it can be undone shortly afterwards.
ALTER TABLE review_logs ADD COLUMN undo_data jsonb;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['activity_days', 'push_subscriptions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY owner_isolation ON %I USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id())',
      t
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO zhilecto_app', t);
  END LOOP;
END $$;
