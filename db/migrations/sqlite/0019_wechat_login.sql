CREATE TABLE wechat_accounts (
  app_id TEXT NOT NULL,
  open_id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  PRIMARY KEY (app_id, open_id),
  UNIQUE (app_id, user_id)
);

ALTER TABLE auth_sessions ADD COLUMN wechat_app_id TEXT;
