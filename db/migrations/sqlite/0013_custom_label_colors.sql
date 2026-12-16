-- Mirrors db/migrations/postgres/0016_custom_label_colors.sql. SQLite cannot alter a CHECK
-- constraint, so the column is replaced (its own CHECK goes with it).

ALTER TABLE topics ADD COLUMN color_next TEXT CHECK (color_next IN ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink') OR color_next GLOB '#[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]');
UPDATE topics SET color_next = color;
ALTER TABLE topics DROP COLUMN color;
ALTER TABLE topics RENAME COLUMN color_next TO color;

ALTER TABLE tags ADD COLUMN color_next TEXT CHECK (color_next IN ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink') OR color_next GLOB '#[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]');
UPDATE tags SET color_next = color;
ALTER TABLE tags DROP COLUMN color;
ALTER TABLE tags RENAME COLUMN color_next TO color;
