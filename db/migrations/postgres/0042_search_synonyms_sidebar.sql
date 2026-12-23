-- Preferences kept with the account (JSON):
--   search_synonyms: the account's own groups of words that mean the same in search
--     (src/features/search/synonyms.ts), next to the built-in table.
--   sidebar_layout: order, hidden entries and folded sections of the desktop sidebar (src/lib/sidebar.ts).
ALTER TABLE profiles ADD COLUMN search_synonyms text CHECK (search_synonyms IS NULL OR char_length(search_synonyms) <= 60000);
ALTER TABLE profiles ADD COLUMN sidebar_layout text CHECK (sidebar_layout IS NULL OR char_length(sidebar_layout) <= 4000);
