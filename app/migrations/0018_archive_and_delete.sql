-- Tidying the start page's list of Campaigns and solo adventures (ADR 0011).
-- Archived: moved out of the main list of the person it is saved to. Nothing else changes.
ALTER TABLE saved_campaign ADD COLUMN archived_at INTEGER;
-- Deleted, as for characters (0006): no link opens it any more, it can be put back for 30 days, then src/trash.ts removes
-- it with everything in it. A new table that refers to a Campaign must be added to that purge.
ALTER TABLE campaign ADD COLUMN deleted_at INTEGER;
