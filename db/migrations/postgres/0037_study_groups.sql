-- 学习小组 (src/features/groups): 2–6 people who keep each other studying. Members see each
-- other's totals only (studied today, how many, streak, this week), never questions or results.
-- Access is checked by the application (membership), like the authentication tables; each
-- member's own activity stays behind its owner policy and is read in that member's context.
--   study_groups.weekly_target: the 合作目标 per member and week (reviews, cards, exam answers).
--   study_group_members.nudges_muted: no 拍一拍 from this group.
--   study_group_nudges: one 拍一拍 per sender, receiver and day.
CREATE TABLE study_groups (
  id            uuid PRIMARY KEY,
  owner_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 30),
  invite_token  text UNIQUE CHECK (invite_token IS NULL OR char_length(invite_token) BETWEEN 16 AND 64),
  weekly_target integer NOT NULL DEFAULT 30 CHECK (weekly_target BETWEEN 5 AND 500),
  timezone      text NOT NULL DEFAULT 'Asia/Shanghai' CHECK (char_length(timezone) BETWEEN 1 AND 64),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX study_groups_owner_idx ON study_groups (owner_id);

CREATE TABLE study_group_members (
  group_id     uuid NOT NULL REFERENCES study_groups (id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  joined_at    timestamptz NOT NULL DEFAULT now(),
  nudges_muted boolean NOT NULL DEFAULT false,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX study_group_members_user_idx ON study_group_members (user_id);

CREATE TABLE study_group_nudges (
  group_id   uuid NOT NULL REFERENCES study_groups (id) ON DELETE CASCADE,
  from_user  uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  to_user    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  day        text NOT NULL CHECK (day ~ '^\d{4}-\d{2}-\d{2}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, from_user, to_user, day)
);
CREATE INDEX study_group_nudges_to_idx ON study_group_nudges (to_user, created_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON study_groups, study_group_members, study_group_nudges TO zhilecto_app;
