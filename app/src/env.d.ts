// Set with `wrangler secret put` or in .dev.vars, so `wrangler types` does not know them.
interface Env {
  RESEND_API_KEY?: string; // without it, sign-in answers 503 and the rest of the app works
  SOLO_EMAILS?: string; // who can start solo adventures; without it, nobody can
  REFEREE_EMAILS?: string; // who else can create group Campaigns, besides SOLO_EMAILS
  TEST_POINTS?: string; // "on" in staging only (wrangler.jsonc): ready-made adventures for trying a feature (ADR 0015)
  RESEND_API_URL?: string; // only the browser checks set this, to a stand-in for Resend
}
