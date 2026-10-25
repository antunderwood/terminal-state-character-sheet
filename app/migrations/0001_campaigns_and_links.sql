CREATE TABLE campaign (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Only the SHA-256 hash of a link token is stored. The primary key is the
-- lookup index.
CREATE TABLE link (
  token_hash TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaign (id),
  kind TEXT NOT NULL CHECK (kind IN ('gm', 'join')),
  created_at INTEGER NOT NULL
);
