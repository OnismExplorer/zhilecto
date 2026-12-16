-- Mirrors db/migrations/postgres/0011_engagement.sql.

ALTER TABLE profiles ADD COLUMN daily_goal INTEGER NOT NULL DEFAULT 10 CHECK (daily_goal BETWEEN 1 AND 200);
ALTER TABLE profiles ADD COLUMN reminder_enabled BOOLEAN NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN reminder_time TEXT NOT NULL DEFAULT '20:00' CHECK (length(reminder_time) = 5 AND reminder_time BETWEEN '00:00' AND '23:59');
ALTER TABLE profiles ADD COLUMN last_reminded_on TEXT CHECK (last_reminded_on IS NULL OR length(last_reminded_on) = 10);

CREATE TABLE activity_days (
  owner_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  day      TEXT NOT NULL CHECK (length(day) = 10),
  count    INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (owner_id, day)
);

CREATE TABLE push_subscriptions (
  id           UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  endpoint     TEXT NOT NULL UNIQUE CHECK (length(endpoint) <= 1000),
  user_agent   TEXT NOT NULL DEFAULT '' CHECK (length(user_agent) <= 300),
  created_at   TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_sent_at TIMESTAMP,
  failures     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX push_subscriptions_owner_idx ON push_subscriptions (owner_id);

ALTER TABLE review_logs ADD COLUMN undo_data JSON;

CREATE TRIGGER activity_days_owner_ins BEFORE INSERT ON activity_days
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: activity_days'); END;
CREATE TRIGGER activity_days_owner_upd BEFORE UPDATE ON activity_days
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: activity_days'); END;
CREATE TRIGGER activity_days_owner_del BEFORE DELETE ON activity_days
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: activity_days'); END;

CREATE TRIGGER push_subscriptions_owner_ins BEFORE INSERT ON push_subscriptions
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: push_subscriptions'); END;
CREATE TRIGGER push_subscriptions_owner_upd BEFORE UPDATE ON push_subscriptions
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: push_subscriptions'); END;
CREATE TRIGGER push_subscriptions_owner_del BEFORE DELETE ON push_subscriptions
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: push_subscriptions'); END;
