-- Summary columns for the Roster, so listing a Campaign never parses sheet
-- JSON (the Free plan allows 10 ms CPU per request). The Worker recomputes
-- them from the sheet on every save, in the same statement as the save (see
-- src/roster.ts). NULL means the sheet has no value for that field.
-- health, resolve and firewall are the maximum minus the ticked damage boxes
-- within the maximum; rep is the number in the sheet's Rep field.
-- No backfill: nothing was deployed before these columns existed. A character saved
-- earlier (a dev database only) shows blank values until its next save.
ALTER TABLE character ADD COLUMN name TEXT;
ALTER TABLE character ADD COLUMN concept TEXT;
ALTER TABLE character ADD COLUMN profession TEXT;
ALTER TABLE character ADD COLUMN humanity_type TEXT;
ALTER TABLE character ADD COLUMN social_status TEXT;
ALTER TABLE character ADD COLUMN health INTEGER;
ALTER TABLE character ADD COLUMN resolve INTEGER;
ALTER TABLE character ADD COLUMN firewall INTEGER;
ALTER TABLE character ADD COLUMN rep INTEGER;
ALTER TABLE character ADD COLUMN cred TEXT;
