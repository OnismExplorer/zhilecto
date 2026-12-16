-- Local development bootstrap. Run once as a PostgreSQL superuser:
--   sudo -u postgres psql -f db/bootstrap-local.sql
-- Creates three roles:
--   zhilecto_owner:  owns schema objects, runs migrations (never used by the web app)
--   zhilecto_app:    used by the web app; no BYPASSRLS, so row level security applies
--   zhilecto_backup: read-only, bypasses row level security — only for pg_dump (npm run db:backup)
-- and three isolated databases: dev, integration tests and end-to-end tests.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'zhilecto_owner') THEN
    CREATE ROLE zhilecto_owner LOGIN PASSWORD 'zhilecto_owner_dev';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'zhilecto_app') THEN
    CREATE ROLE zhilecto_app LOGIN PASSWORD 'zhilecto_app_dev' NOSUPERUSER NOBYPASSRLS;
  END IF;
  -- Every table forces row level security (even for its owner), so a complete dump needs a role
  -- that bypasses it. pg_read_all_data (PostgreSQL 14+) lets it read, and nothing more.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'zhilecto_backup') THEN
    CREATE ROLE zhilecto_backup LOGIN PASSWORD 'zhilecto_backup_dev' NOSUPERUSER BYPASSRLS;
  END IF;
  GRANT pg_read_all_data TO zhilecto_backup;
END $$;

SELECT 'CREATE DATABASE zhilecto_dev OWNER zhilecto_owner'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'zhilecto_dev')\gexec
SELECT 'CREATE DATABASE zhilecto_test OWNER zhilecto_owner'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'zhilecto_test')\gexec
SELECT 'CREATE DATABASE zhilecto_e2e OWNER zhilecto_owner'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'zhilecto_e2e')\gexec
