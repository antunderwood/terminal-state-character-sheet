-- What a solo roll changed, so the newest one can be taken back and rolled again (ADR 0014). JSON, see Undo in
-- src/reroll.ts. Empty for events that are not rolls, and for rolls made before this.
ALTER TABLE solo_event ADD COLUMN undo TEXT;
