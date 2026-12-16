-- When administrators were last emailed about a burst of server errors (see
-- src/features/admin/error-alerts.ts); at most one message an hour.
ALTER TABLE system_settings ADD COLUMN error_alert_at timestamptz;
