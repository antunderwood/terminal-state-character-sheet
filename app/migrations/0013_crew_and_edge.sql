-- System Edge (PROXIE p.12): the pool, and whether the system owes a spend before anything else is asked.
ALTER TABLE solo_adventure ADD COLUMN edge INTEGER NOT NULL DEFAULT 0 CHECK (edge >= 0);
ALTER TABLE solo_adventure ADD COLUMN spend_due INTEGER NOT NULL DEFAULT 0;

-- The story also holds sheet rolls, Style spends and Edge. SQLite cannot change a CHECK, so solo_event is rebuilt.
-- This time without a list of kinds: src/solo.ts is the only writer and types them. Nothing refers to the table.
CREATE TABLE solo_event_new (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES solo_adventure (campaign_id),
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (campaign_id, seq)
);
INSERT INTO solo_event_new (id, campaign_id, seq, kind, data, created_at) SELECT id, campaign_id, seq, kind, data, created_at FROM solo_event;
DROP TABLE solo_event;
ALTER TABLE solo_event_new RENAME TO solo_event;
