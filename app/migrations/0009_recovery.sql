-- GM link recovery by email. One confirmed address per Campaign, lower case.
CREATE TABLE recovery_email (
  campaign_id TEXT PRIMARY KEY REFERENCES campaign (id),
  email TEXT NOT NULL,
  confirmed_at INTEGER NOT NULL
);
CREATE INDEX recovery_email_by_email ON recovery_email (email);

-- Short-lived tokens, stored as SHA-256 hashes like links. 'confirm' and 'signin' are emailed and
-- work once; 'session' is what a used 'signin' becomes, and never leaves the page that opened it.
CREATE TABLE recovery_token (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('confirm', 'signin', 'session')),
  email TEXT NOT NULL,
  campaign_id TEXT REFERENCES campaign (id), -- only for 'confirm'
  expires_at INTEGER NOT NULL
);

-- What was sent in the last day, to limit it. Holds a hash of the address, not the address.
CREATE TABLE recovery_send (
  kind TEXT NOT NULL,
  email_hash TEXT NOT NULL,
  campaign_id TEXT,
  sent_at INTEGER NOT NULL
);
CREATE INDEX recovery_send_by_time ON recovery_send (sent_at);
