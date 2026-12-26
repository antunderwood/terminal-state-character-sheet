-- When a group's Referee last ended a session with the debrief (core p.274), NULL before the first time. It keeps one debrief
-- from being given twice by two open pages.
ALTER TABLE campaign ADD COLUMN debriefed_at INTEGER;
