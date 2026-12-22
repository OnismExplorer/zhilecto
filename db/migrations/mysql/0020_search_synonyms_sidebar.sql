-- Mirrors db/migrations/postgres/0042_search_synonyms_sidebar.sql (lengths kept by the column types and the app).
ALTER TABLE `profiles`
  ADD COLUMN `search_synonyms` MEDIUMTEXT,
  ADD COLUMN `sidebar_layout` TEXT;
