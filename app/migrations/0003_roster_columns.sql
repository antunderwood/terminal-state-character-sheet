-- Summary columns for the Roster, so listing a Campaign never parses sheet
-- JSON (the Free plan allows 10 ms CPU per request). The Worker recomputes
-- them from the sheet on every save, in the same statement as the save (see
-- src/roster.ts). NULL means the sheet has no value for that field.
-- health, resolve and firewall are the maximum minus the ticked damage boxes
-- within the maximum; rep is the number in the sheet's Rep field.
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

-- Backfill characters saved before this migration (ticket 4), so they are
-- not blank in the Roster until their next save. Same rules as src/roster.ts.
UPDATE character SET
  name = NULLIF(json_extract(sheet, '$.name'), ''),
  concept = NULLIF(json_extract(sheet, '$.co'), ''),
  profession = NULLIF(json_extract(sheet, '$.pr'), ''),
  humanity_type = NULLIF(json_extract(sheet, '$.ht'), ''),
  social_status = NULLIF(json_extract(sheet, '$.ss'), ''),
  rep = CAST(NULLIF(json_extract(sheet, '$.rep'), '') AS INTEGER),
  cred = NULLIF(json_extract(sheet, '$.cred'), '');

UPDATE character SET health = CASE
  WHEN CAST(NULLIF(json_extract(sheet, '$.hp'), '') AS INTEGER) IS NULL THEN NULL
  ELSE max(0, CAST(json_extract(sheet, '$.hp') AS INTEGER) - (
    SELECT count(*) FROM json_each(character.sheet)
    WHERE key GLOB 'hpt[0-9]' AND value = 1
      AND CAST(substr(key, 4) AS INTEGER) < CAST(json_extract(character.sheet, '$.hp') AS INTEGER)))
END;

UPDATE character SET resolve = CASE
  WHEN CAST(NULLIF(json_extract(sheet, '$.rs'), '') AS INTEGER) IS NULL THEN NULL
  ELSE max(0, CAST(json_extract(sheet, '$.rs') AS INTEGER) - (
    SELECT count(*) FROM json_each(character.sheet)
    WHERE key GLOB 'rst[0-9]' AND value = 1
      AND CAST(substr(key, 4) AS INTEGER) < CAST(json_extract(character.sheet, '$.rs') AS INTEGER)))
END;

UPDATE character SET firewall = CASE
  WHEN CAST(NULLIF(json_extract(sheet, '$.fw'), '') AS INTEGER) IS NULL THEN NULL
  ELSE max(0, CAST(json_extract(sheet, '$.fw') AS INTEGER) - (
    SELECT count(*) FROM json_each(character.sheet)
    WHERE key GLOB 'fwt[0-9]' AND value = 1
      AND CAST(substr(key, 4) AS INTEGER) < CAST(json_extract(character.sheet, '$.fw') AS INTEGER)))
END;
