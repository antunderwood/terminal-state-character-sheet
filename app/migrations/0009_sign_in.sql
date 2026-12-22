-- Sign-in by email (ADR 0004). There is no account record: a person is a confirmed address, lower case.

-- The one address a Campaign or solo adventure is saved to, if any.
CREATE TABLE saved_campaign (
  campaign_id TEXT PRIMARY KEY REFERENCES campaign (id),
  email TEXT NOT NULL,
  saved_at INTEGER NOT NULL
);
CREATE INDEX saved_campaign_by_email ON saved_campaign (email);

-- Emailed sign-in links. Work once; stored as hashes, like every token.
CREATE TABLE sign_in_token (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  campaign_id TEXT REFERENCES campaign (id), -- to save on signing in, if any
  expires_at INTEGER NOT NULL
);

-- A signed-in browser. The token is in a cookie.
CREATE TABLE session (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- What was sent in the last day, to limit it. Holds a hash of the address, not the address.
CREATE TABLE sign_in_send (
  kind TEXT NOT NULL CHECK (kind IN ('known', 'new')),
  email_hash TEXT NOT NULL,
  sent_at INTEGER NOT NULL
);
CREATE INDEX sign_in_send_by_time ON sign_in_send (sent_at);
