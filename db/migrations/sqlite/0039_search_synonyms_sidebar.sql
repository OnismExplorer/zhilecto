-- Mirrors db/migrations/postgres/0042_search_synonyms_sidebar.sql.
ALTER TABLE profiles ADD COLUMN search_synonyms TEXT CHECK (search_synonyms IS NULL OR length(search_synonyms) <= 60000);
ALTER TABLE profiles ADD COLUMN sidebar_layout TEXT CHECK (sidebar_layout IS NULL OR length(sidebar_layout) <= 4000);
