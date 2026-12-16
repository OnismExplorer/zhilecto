-- Mirrors db/migrations/postgres/0032_admin_roles.sql.
CREATE TABLE admin_roles (
  id          UUID PRIMARY KEY NOT NULL,
  name        TEXT NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 30),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 200),
  created_at  TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE admin_role_permissions (
  role_id    UUID NOT NULL REFERENCES admin_roles (id) ON DELETE CASCADE,
  permission TEXT NOT NULL CHECK (length(permission) BETWEEN 1 AND 40),
  PRIMARY KEY (role_id, permission)
);
CREATE INDEX admin_role_permissions_permission_idx ON admin_role_permissions (permission);

CREATE TABLE admin_user_roles (
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role_id    UUID NOT NULL REFERENCES admin_roles (id) ON DELETE CASCADE,
  granted_by UUID REFERENCES users (id) ON DELETE SET NULL,
  granted_at TIMESTAMP NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, role_id)
);
CREATE INDEX admin_user_roles_role_idx ON admin_user_roles (role_id);

INSERT INTO admin_roles (id, name, description) VALUES
  ('a0d4f3c2-6b1e-4c7a-9e2f-000000000001', '运营', '发布公告、生成邀请、审核投稿'),
  ('a0d4f3c2-6b1e-4c7a-9e2f-000000000002', '审计员', '只读：查看用户、操作日志和错误日志');
INSERT INTO admin_role_permissions (role_id, permission) VALUES
  ('a0d4f3c2-6b1e-4c7a-9e2f-000000000001', 'users.view'),
  ('a0d4f3c2-6b1e-4c7a-9e2f-000000000001', 'announcements.manage'),
  ('a0d4f3c2-6b1e-4c7a-9e2f-000000000001', 'invites.manage'),
  ('a0d4f3c2-6b1e-4c7a-9e2f-000000000001', 'contributions.review'),
  ('a0d4f3c2-6b1e-4c7a-9e2f-000000000002', 'users.view'),
  ('a0d4f3c2-6b1e-4c7a-9e2f-000000000002', 'audit.view'),
  ('a0d4f3c2-6b1e-4c7a-9e2f-000000000002', 'errors.view');
