-- Roll log (spec #20, ticket #25): one row per roll, scoped to a Campaign. A roll is created
-- by one request and later updated in place by a push (ticket #26), so request and result are
-- JSON text. character_id has no foreign key: a roll outlives a purged character and keeps
-- the roller's name. Never soft deleted.
CREATE TABLE roll (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaign (id),
  character_id TEXT,
  roller TEXT NOT NULL,
  label TEXT NOT NULL,
  request TEXT NOT NULL,
  result TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX roll_campaign ON roll (campaign_id, created_at DESC);
