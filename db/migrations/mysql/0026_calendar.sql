-- Mirrors db/migrations/postgres/0049_calendar.sql.
ALTER TABLE `profiles` ADD COLUMN `calendar` JSON;
