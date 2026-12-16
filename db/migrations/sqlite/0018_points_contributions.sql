-- Mirrors db/migrations/postgres/0021_points_contributions.sql.
CREATE TABLE point_ledger (
  id         UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  delta      INTEGER NOT NULL CHECK (delta <> 0 AND delta BETWEEN -10000 AND 10000),
  reason     TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 40),
  ref        TEXT CHECK (ref IS NULL OR length(ref) <= 80),
  created_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX point_ledger_owner_idx ON point_ledger (owner_id, created_at DESC);
CREATE UNIQUE INDEX point_ledger_once ON point_ledger (owner_id, reason, ref) WHERE ref IS NOT NULL;

CREATE TABLE reward_unlocks (
  owner_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  item        TEXT NOT NULL CHECK (length(item) BETWEEN 1 AND 40),
  unlocked_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (owner_id, item)
);
ALTER TABLE profiles ADD COLUMN card_theme TEXT NOT NULL DEFAULT '' CHECK (length(card_theme) <= 40);
ALTER TABLE profiles ADD COLUMN avatar_frame TEXT NOT NULL DEFAULT '' CHECK (length(avatar_frame) <= 40);

CREATE TABLE bank_contributions (
  id               UUID PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))),
  owner_id         UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- No foreign key: a deleted bank must not cascade into other users' rows (owner write guards).
  bank_id          UUID NOT NULL,
  question_id      UUID,
  payload          JSON NOT NULL,
  note             TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  review_note      TEXT NOT NULL DEFAULT '' CHECK (length(review_note) <= 500),
  reviewed_at      TIMESTAMP,
  bank_question_id UUID,
  points           INTEGER NOT NULL DEFAULT 0,
  created_at       TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX bank_contributions_owner_idx ON bank_contributions (owner_id, created_at DESC);
CREATE INDEX bank_contributions_pending_idx ON bank_contributions (created_at) WHERE status = 'pending';
CREATE UNIQUE INDEX bank_contributions_once ON bank_contributions (owner_id, bank_id, question_id) WHERE status IN ('pending', 'approved');

ALTER TABLE bank_questions ADD COLUMN contributed_by UUID REFERENCES users (id) ON DELETE SET NULL;

CREATE TRIGGER point_ledger_owner_ins BEFORE INSERT ON point_ledger
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: point_ledger'); END;
CREATE TRIGGER point_ledger_owner_upd BEFORE UPDATE ON point_ledger
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: point_ledger'); END;
CREATE TRIGGER point_ledger_owner_del BEFORE DELETE ON point_ledger
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: point_ledger'); END;

CREATE TRIGGER reward_unlocks_owner_ins BEFORE INSERT ON reward_unlocks
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: reward_unlocks'); END;
CREATE TRIGGER reward_unlocks_owner_upd BEFORE UPDATE ON reward_unlocks
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: reward_unlocks'); END;
CREATE TRIGGER reward_unlocks_owner_del BEFORE DELETE ON reward_unlocks
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: reward_unlocks'); END;

CREATE TRIGGER bank_contributions_owner_ins BEFORE INSERT ON bank_contributions
WHEN app_user_id() IS NOT NULL AND NEW.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: bank_contributions'); END;
CREATE TRIGGER bank_contributions_owner_upd BEFORE UPDATE ON bank_contributions
WHEN app_user_id() IS NOT NULL AND (OLD.owner_id IS NOT app_user_id() OR NEW.owner_id IS NOT app_user_id())
BEGIN SELECT RAISE(ABORT, 'owner_isolation: bank_contributions'); END;
CREATE TRIGGER bank_contributions_owner_del BEFORE DELETE ON bank_contributions
WHEN app_user_id() IS NOT NULL AND OLD.owner_id IS NOT app_user_id()
BEGIN SELECT RAISE(ABORT, 'owner_isolation: bank_contributions'); END;
