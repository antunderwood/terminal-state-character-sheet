-- What a printed scenario asks the player to keep: secrets held until they surface, and tracks that move a step at a time.
-- data is JSON: a secret's {text, seq, surfaced}, or a track's {name, low, high, at, notes}, notes by step.
CREATE TABLE solo_aid (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES solo_adventure (campaign_id),
  kind TEXT NOT NULL CHECK (kind IN ('secret', 'track')),
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX solo_aid_campaign ON solo_aid (campaign_id, created_at);
