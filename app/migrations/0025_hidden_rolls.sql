-- A roll the Referee made for an NPC and has not shown to the players: only a Referee link ever reads it.
ALTER TABLE roll ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
