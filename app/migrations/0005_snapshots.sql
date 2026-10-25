-- Snapshots (ticket 10). A Scenario now has a lifecycle: not_started, running,
-- ended. Starting it freezes a 'start' Snapshot of every participant and ending
-- it freezes an 'end' Snapshot, each copied in one atomic batch with the status
-- change (see src/snapshots.ts). Participants cannot change once started, so
-- every participant ends up with both.
--
-- A Snapshot is a read-only copy of the Character record: the sheet JSON, its
-- schema version, and the revision it was taken at. Nothing ever updates a
-- scenario_snapshot row. The composite foreign keys tie each row to a Scenario
-- and a character of the same Campaign. A purge of a character or Scenario must
-- delete its scenario_snapshot rows first.
ALTER TABLE scenario ADD COLUMN status TEXT NOT NULL DEFAULT 'not_started'
  CHECK (status IN ('not_started', 'running', 'ended'));
ALTER TABLE scenario ADD COLUMN started_at INTEGER;
ALTER TABLE scenario ADD COLUMN ended_at INTEGER;

CREATE TABLE scenario_snapshot (
  id TEXT PRIMARY KEY,
  scenario_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  character_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('start', 'end')),
  sheet TEXT NOT NULL,
  schema_version INTEGER,
  rev INTEGER NOT NULL,
  taken_at INTEGER NOT NULL,
  -- One start and one end per participant: a second start or end of the same
  -- Scenario (a race) fails here and rolls the whole batch back.
  UNIQUE (scenario_id, character_id, kind),
  FOREIGN KEY (scenario_id, campaign_id) REFERENCES scenario (id, campaign_id),
  FOREIGN KEY (character_id, campaign_id) REFERENCES character (id, campaign_id)
);

CREATE INDEX scenario_snapshot_character ON scenario_snapshot (character_id);
