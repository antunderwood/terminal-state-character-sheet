-- The Referee's table (ADR 0017). table_edge is the Referee's own pool for this session (core p.257): rolls add to it as they
-- are stored, and Start session empties it. session_at is when that was last pressed, NULL before the first time.
-- The Game Meters are optional for a group (core p.258), so they do nothing until meters_on is 1. A solo adventure keeps
-- its Edge and meters in solo_adventure and leaves these alone. The names differ from that table's because queries join the two,
-- and the Worker still running while this is applied must keep working.
ALTER TABLE campaign ADD COLUMN table_edge INTEGER NOT NULL DEFAULT 0;
ALTER TABLE campaign ADD COLUMN session_at INTEGER;
ALTER TABLE campaign ADD COLUMN meters_on INTEGER NOT NULL DEFAULT 0;
ALTER TABLE campaign ADD COLUMN table_surveillance INTEGER NOT NULL DEFAULT 0;
ALTER TABLE campaign ADD COLUMN table_survival INTEGER NOT NULL DEFAULT 0;
