import { env, exports } from "cloudflare:workers";
import { hashToken, newToken } from "../src/tokens";

// Signs an address in without the emails, and returns its cookie.
export async function cookieFor(email: string) {
  const token = newToken();
  await env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken(token), email, Date.now() + 60_000).run();
  return `__Host-ts_session=${token}`;
}

// A Campaign that is on nobody's list, like those made before creating one needed signing in.
export async function makeCampaign(name = "Neon Rain") {
  const cookie = await cookieFor("referee@example.com");
  const res = await exports.default.fetch("https://terminal-state.test/api/campaigns", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name }),
  });
  if (res.status !== 201) throw new Error(`no Campaign: ${res.status} ${await res.text()}`);
  const made = (await res.json()) as { id: string; name: string; gmLink: string; joinLink: string };
  await env.DB.batch([
    env.DB.prepare("DELETE FROM saved_campaign WHERE campaign_id = ?").bind(made.id),
    env.DB.prepare("DELETE FROM session WHERE token_hash = ?").bind(await hashToken(cookie.split("=")[1])),
  ]);
  return made;
}
