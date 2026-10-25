-- Scenarios (ticket 8): a named, noted session inside a Campaign, with the
-- characters taking part. Both tables carry campaign_id and use composite
-- foreign keys, so a participant row can only ever join a Scenario to a
-- character of the same Campaign. Snapshots (ticket 10) and soft delete
-- (ticket 11) will add their own columns or tables.
--
-- Creation order is the table's rowid order: created_at alone can tie.
CREATE UNIQUE INDEX character_id_campaign ON character (id, campaign_id);

CREATE TABLE scenario (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaign (id),
  name TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (id, campaign_id)
);

CREATE INDEX scenario_campaign ON scenario (campaign_id);

CREATE TABLE scenario_participant (
  scenario_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  character_id TEXT NOT NULL,
  PRIMARY KEY (scenario_id, character_id),
  FOREIGN KEY (scenario_id, campaign_id) REFERENCES scenario (id, campaign_id),
  FOREIGN KEY (character_id, campaign_id) REFERENCES character (id, campaign_id)
);
