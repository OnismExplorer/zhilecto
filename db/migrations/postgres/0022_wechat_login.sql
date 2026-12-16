CREATE TABLE wechat_accounts (
  app_id text NOT NULL,
  open_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  PRIMARY KEY (app_id, open_id),
  UNIQUE (app_id, user_id)
);

ALTER TABLE auth_sessions ADD COLUMN wechat_app_id text;
GRANT SELECT, INSERT, UPDATE, DELETE ON wechat_accounts TO zhilecto_app;
