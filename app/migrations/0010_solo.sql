-- Solo adventures (PROXIE). An adventure is a campaign row with a solo_adventure row beside it. It has one
-- secret link, stored as a hash here and not in link, so a solo link can never act as a GM or Join link.
CREATE TABLE solo_adventure (
  campaign_id TEXT PRIMARY KEY REFERENCES campaign (id),
  token_hash TEXT NOT NULL UNIQUE,
  surveillance INTEGER NOT NULL DEFAULT 0,
  survival INTEGER NOT NULL DEFAULT 0,
  -- The query still waiting to be accepted or pushed, if any.
  open_event_id TEXT,
  -- The number of the last event.
  seq INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Everything PROXIE did, in order. Never purged by age. An event is written in one batch with the state it
-- changes; two at once would take the same seq, so the second fails whole.
CREATE TABLE solo_event (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES solo_adventure (campaign_id),
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('query', 'push', 'accept', 'meters', 'keywords')),
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (campaign_id, seq)
);
