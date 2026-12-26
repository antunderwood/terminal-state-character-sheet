-- Encounter cards and Downtime Events at the Referee's table. table_card is the one on show, as JSON, NULL when there is none.
-- table_met lists the encounter cards drawn this session, oldest first, because the book redraws those (core p.268).
ALTER TABLE campaign ADD COLUMN table_card TEXT;
ALTER TABLE campaign ADD COLUMN table_met TEXT NOT NULL DEFAULT '[]';
