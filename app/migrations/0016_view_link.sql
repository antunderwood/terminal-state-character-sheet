-- The view-only link of a solo adventure, or null while it is not shared. Kept readable, as a Join link's token is
-- (0011), so the player can copy it again: it opens only what the player chose to show (ADR 0008).
ALTER TABLE solo_adventure ADD COLUMN view_token TEXT;
CREATE UNIQUE INDEX solo_adventure_view ON solo_adventure (view_token);
