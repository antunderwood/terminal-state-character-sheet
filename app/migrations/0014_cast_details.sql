-- A Cast entry is a name (text), an attitude and a location. Entries from before this keep their whole line as the name.
ALTER TABLE solo_item ADD COLUMN attitude TEXT NOT NULL DEFAULT '';
ALTER TABLE solo_item ADD COLUMN location TEXT NOT NULL DEFAULT '';
