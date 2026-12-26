-- The line a player leaves themselves when they stop (PROXIE p.18), and the number of the newest event then: once the
-- story moves on past it, the page stops showing it.
ALTER TABLE solo_adventure ADD COLUMN stop_line TEXT NOT NULL DEFAULT '';
ALTER TABLE solo_adventure ADD COLUMN stop_seq INTEGER NOT NULL DEFAULT 0;
