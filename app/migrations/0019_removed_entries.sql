-- What a player took out of a solo journal (ADR 0013). Events stay in their place, marked with the removal that took
-- them, so their order and what they refer to survive. Notes move into data, which leaves room to write there again.
-- data is JSON: {notes, back, due, open}, see src/removal.ts.
CREATE TABLE solo_removed (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES solo_adventure (campaign_id),
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX solo_removed_campaign ON solo_removed (campaign_id, created_at);
ALTER TABLE solo_event ADD COLUMN removed_by TEXT;
