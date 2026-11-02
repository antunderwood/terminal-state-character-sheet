-- Party view (spec #19): when 1, Players with a Join or Edit link can read a summary of the
-- Campaign's characters (src/index.ts, GET /api/party). Off by default, so every existing
-- Campaign keeps its privacy. Only the GM link changes it.
ALTER TABLE campaign ADD COLUMN party_view INTEGER NOT NULL DEFAULT 0;
