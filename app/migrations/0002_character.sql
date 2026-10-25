-- A Character record: the live copy of one character's sheet. The sheet JSON
-- is stored as TEXT (D1 has no JSON type) and always passed with bind(). Only
-- the SHA-256 hash of the Edit token is stored. rev starts at 1 and goes up on
-- every save; schema_version is the sheet's own _v (NULL for a blank sheet).
CREATE TABLE character (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaign (id),
  edit_token_hash TEXT NOT NULL UNIQUE,
  sheet TEXT NOT NULL,
  schema_version INTEGER,
  rev INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX character_campaign ON character (campaign_id);
