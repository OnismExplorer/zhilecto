-- Topics and tags may also carry a custom colour (#rrggbb, lower case) chosen with the colour picker.

ALTER TABLE topics DROP CONSTRAINT topics_color_check;
ALTER TABLE topics ADD CONSTRAINT topics_color_check CHECK (color IN ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink') OR color ~ '^#[0-9a-f]{6}$');
ALTER TABLE tags DROP CONSTRAINT tags_color_check;
ALTER TABLE tags ADD CONSTRAINT tags_color_check CHECK (color IN ('slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink') OR color ~ '^#[0-9a-f]{6}$');
