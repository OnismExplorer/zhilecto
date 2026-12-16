-- Announcements that cannot be closed (a maintenance notice that must stay up), and how long the
-- audit log keeps entries of each kind (days; NULL keeps them for good).
ALTER TABLE announcements ADD COLUMN dismissible boolean NOT NULL DEFAULT true;

ALTER TABLE system_settings
  ADD COLUMN audit_keep_create integer CHECK (audit_keep_create IS NULL OR audit_keep_create BETWEEN 30 AND 3650),
  ADD COLUMN audit_keep_update integer CHECK (audit_keep_update IS NULL OR audit_keep_update BETWEEN 30 AND 3650),
  ADD COLUMN audit_keep_delete integer CHECK (audit_keep_delete IS NULL OR audit_keep_delete BETWEEN 30 AND 3650);
UPDATE system_settings SET audit_keep_create = 365, audit_keep_update = 365, audit_keep_delete = 730 WHERE id = 1;
CREATE INDEX admin_audit_log_action_idx ON admin_audit_log (action, created_at);
