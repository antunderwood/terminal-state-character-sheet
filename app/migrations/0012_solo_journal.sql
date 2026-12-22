-- The solo journal: scenes in the event log, notes written between events, and the Threads and Cast lists.
-- SQLite cannot change a CHECK, so solo_event is rebuilt with 'scene' added. Nothing refers to the table.
-- As before, events are never purged by age, and two at once would take the same seq, so the second fails whole.
CREATE TABLE solo_event_new (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES solo_adventure (campaign_id),
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('query', 'push', 'accept', 'meters', 'keywords', 'scene')),
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (campaign_id, seq)
);
INSERT INTO solo_event_new (id, campaign_id, seq, kind, data, created_at) SELECT id, campaign_id, seq, kind, data, created_at FROM solo_event;
DROP TABLE solo_event;
ALTER TABLE solo_event_new RENAME TO solo_event;

-- At most one note after each event; after_seq 0 is before the first. content is the editor's JSON.
CREATE TABLE solo_note (
  campaign_id TEXT NOT NULL REFERENCES solo_adventure (campaign_id),
  after_seq INTEGER NOT NULL,
  content TEXT NOT NULL,
  rev INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (campaign_id, after_seq)
);

CREATE TABLE solo_item (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES solo_adventure (campaign_id),
  list TEXT NOT NULL CHECK (list IN ('thread', 'cast')),
  text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX solo_item_campaign ON solo_item (campaign_id, created_at);
