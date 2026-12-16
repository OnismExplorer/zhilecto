-- Roles for the administration console (role-based access control). A role is a named set of
-- permissions (the catalog is in src/features/admin/permissions.ts); an account's permissions are
-- the union of its roles'. Super administrators stay in system_administrators and hold every
-- permission. Read and written by the schema owner only, like the audit log; ids come from the
-- application.
CREATE TABLE admin_roles (
  id          uuid PRIMARY KEY,
  name        text NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 1 AND 30),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 200),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_role_permissions (
  role_id    uuid NOT NULL REFERENCES admin_roles (id) ON DELETE CASCADE,
  permission text NOT NULL CHECK (char_length(permission) BETWEEN 1 AND 40),
  PRIMARY KEY (role_id, permission)
);
CREATE INDEX admin_role_permissions_permission_idx ON admin_role_permissions (permission);

CREATE TABLE admin_user_roles (
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role_id    uuid NOT NULL REFERENCES admin_roles (id) ON DELETE CASCADE,
  granted_by uuid REFERENCES users (id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);
CREATE INDEX admin_user_roles_role_idx ON admin_user_roles (role_id);

-- Two starting points, changed or deleted like any other role.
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
