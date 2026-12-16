-- Points (积分), their shop, and contributions to the official banks.
--
-- The ledger, the unlocks and the contributions enable row level security without forcing it:
-- a user reads and writes only their own rows, while reviewing contributions and awarding their
-- points happen on the schema-owner connection after an administrator check (as with the AI
-- access requests).

-- Every point earned or spent; the balance is the sum. One award per (reason, ref), so a
-- milestone, a day's goal or a contribution never counts twice.
CREATE TABLE point_ledger (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  delta      integer NOT NULL CHECK (delta <> 0 AND delta BETWEEN -10000 AND 10000),
  reason     text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 40),
  ref        text CHECK (ref IS NULL OR char_length(ref) <= 80),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX point_ledger_owner_idx ON point_ledger (owner_id, created_at DESC);
CREATE UNIQUE INDEX point_ledger_once ON point_ledger (owner_id, reason, ref) WHERE ref IS NOT NULL;

-- Things bought for good (share card themes, avatar frames).
CREATE TABLE reward_unlocks (
  owner_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  item        text NOT NULL CHECK (char_length(item) BETWEEN 1 AND 40),
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, item)
);
ALTER TABLE profiles ADD COLUMN card_theme text NOT NULL DEFAULT '' CHECK (char_length(card_theme) <= 40);
ALTER TABLE profiles ADD COLUMN avatar_frame text NOT NULL DEFAULT '' CHECK (char_length(avatar_frame) <= 40);

-- A question offered to an official bank, as it was when offered; an administrator approves it
-- (it is added to the bank, credited to its author) or returns it with a note.
CREATE TABLE bank_contributions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  bank_id          uuid NOT NULL REFERENCES banks (id) ON DELETE CASCADE,
  -- The contributor's own question it came from (no foreign key: it may be deleted later).
  question_id      uuid,
  payload          jsonb NOT NULL,
  note             text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  review_note      text NOT NULL DEFAULT '' CHECK (char_length(review_note) <= 500),
  reviewed_at      timestamptz,
  bank_question_id uuid,
  points           integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bank_contributions_owner_idx ON bank_contributions (owner_id, created_at DESC);
CREATE INDEX bank_contributions_pending_idx ON bank_contributions (created_at) WHERE status = 'pending';
-- The same question is offered to a bank once while it is waiting or accepted.
CREATE UNIQUE INDEX bank_contributions_once ON bank_contributions (owner_id, bank_id, question_id) WHERE status IN ('pending', 'approved');

-- Questions added from contributions say whose they were.
ALTER TABLE bank_questions ADD COLUMN contributed_by uuid REFERENCES users (id) ON DELETE SET NULL;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['point_ledger', 'reward_unlocks', 'bank_contributions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_isolation ON %I USING (owner_id = app.current_user_id()) WITH CHECK (owner_id = app.current_user_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO zhilecto_app', t);
  END LOOP;
END $$;
