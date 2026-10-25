-- Trash (ticket 11): deleting a character or Scenario sets deleted_at (epoch ms)
-- instead of removing the row. NULL means live. Every read in the Worker filters
-- on it; the scheduled purge (src/trash.ts) removes rows deleted more than 30 days
-- ago together with everything that references them.
ALTER TABLE character ADD COLUMN deleted_at INTEGER;
ALTER TABLE scenario ADD COLUMN deleted_at INTEGER;
