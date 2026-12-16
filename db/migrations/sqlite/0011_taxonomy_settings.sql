-- Mirrors db/migrations/postgres/0014_taxonomy_settings.sql.

ALTER TABLE topics ADD COLUMN color TEXT CHECK (color IN ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'));
ALTER TABLE topics ADD COLUMN description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 2000);

ALTER TABLE tags ADD COLUMN color TEXT CHECK (color IN ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'));
ALTER TABLE tags ADD COLUMN description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 2000);
