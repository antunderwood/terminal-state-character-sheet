// Set with `wrangler secret put` or in .dev.vars, so `wrangler types` does not know them.
interface Env {
  RESEND_API_KEY?: string; // without it, recovery answers 503 and the rest of the app works
  RESEND_API_URL?: string; // only the browser checks set this, to a stand-in for Resend
}
