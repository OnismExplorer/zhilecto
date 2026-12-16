-- Mirrors db/migrations/postgres/0031_announcements_audit_retention.sql.
ALTER TABLE announcements ADD COLUMN dismissible BOOLEAN NOT NULL DEFAULT 1;
ALTER TABLE system_settings ADD COLUMN audit_keep_create INTEGER CHECK (audit_keep_create IS NULL OR audit_keep_create BETWEEN 30 AND 3650);
ALTER TABLE system_settings ADD COLUMN audit_keep_update INTEGER CHECK (audit_keep_update IS NULL OR audit_keep_update BETWEEN 30 AND 3650);
ALTER TABLE system_settings ADD COLUMN audit_keep_delete INTEGER CHECK (audit_keep_delete IS NULL OR audit_keep_delete BETWEEN 30 AND 3650);
UPDATE system_settings SET audit_keep_create = 365, audit_keep_update = 365, audit_keep_delete = 730 WHERE id = 1;
CREATE INDEX admin_audit_log_action_idx ON admin_audit_log (action, created_at);
