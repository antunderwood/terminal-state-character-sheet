-- The Join link's token, so the GM dashboard can show the link again (ADR 0003). Only for kind 'join': GM and
-- Edit tokens are never stored. NULL on a Campaign made before this, until its Join link is next opened or replaced.
ALTER TABLE link ADD COLUMN token TEXT CHECK (token IS NULL OR kind = 'join');
