-- Characters a signed-in person made outside any Campaign (ADR 0010). They live in a campaign row of their own, one for
-- each address, which has no links and is not in saved_campaign, so it never appears or opens as a Campaign.
CREATE TABLE shelf (
  email TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL UNIQUE REFERENCES campaign (id)
);
