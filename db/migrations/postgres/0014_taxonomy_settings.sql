-- Topics and tags: a colour from the fixed palette (src/lib/taxonomy.ts) and a description.

ALTER TABLE topics ADD COLUMN color text CHECK (color IN ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'));
ALTER TABLE topics ADD COLUMN description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000);

ALTER TABLE tags ADD COLUMN color text CHECK (color IN ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'));
ALTER TABLE tags ADD COLUMN description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000);
