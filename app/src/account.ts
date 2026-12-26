// Sign-in by email (ADR 0004). Someone who opens the link sent to their address gets a session cookie. A
// Campaign or solo adventure saved to that address can then be opened without its secret link.
//
// Emails carry a token that expires and works once, in the URL fragment (ADR 0003), never a GM or adventure
// link: the mail provider keeps a copy of what it sends.
import { hashToken, newToken } from "./tokens";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const LINK_MS = 15 * 60_000;
const SESSION_DAYS = 30;

// Resend's free plan stops at 100 emails a day. An address with something saved has its own allowance, so
// nobody can lock such people out by asking for emails to made-up addresses.
const PER_DAY = { known: 50, new: 40 } as const;
const PER_ADDRESS_PER_HOUR = 3;

const COOKIE = "__Host-ts_session";
const cookie = (value: string, maxAge: number) => `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

const error = (status: number, message: string) => Response.json({ error: message }, { status });
const NOT_SET_UP = "Email is not set up on this site";

function sessionToken(request: Request): string | null {
  const m = new RegExp(`(?:^|; )${COOKIE}=([A-Za-z0-9_-]+)`).exec(request.headers.get("cookie") ?? "");
  return m ? m[1] : null;
}

// The signed-in address, or null.
export async function sessionEmail(request: Request, env: Env): Promise<string | null> {
  const token = sessionToken(request);
  if (!token) return null;
  const row = await env.DB.prepare("SELECT email FROM session WHERE token_hash = ? AND expires_at > ?")
    .bind(await hashToken(token), Date.now())
    .first<{ email: string }>();
  return row?.email ?? null;
}

// Lists of addresses are split by commas, semicolons or spaces.
const listed = (list: string | undefined, email: string) => (list ?? "").toLowerCase().split(/[\s,;]+/).includes(email);
// Whether an address may start solo adventures.
export const maySolo = (env: Env, email: string) => listed(env.SOLO_EMAILS, email);
// Whether an address may create group Campaigns. Everyone who may start solo adventures may.
export const mayReferee = (env: Env, email: string) => maySolo(env, email) || listed(env.REFEREE_EMAILS, email);

// The Campaign or adventure named in x-campaign, if it is saved to the signed-in address. Naming it in a
// header, not only the path, also keeps other sites out: a browser will not send it for them.
export async function savedCampaignId(request: Request, env: Env): Promise<string | null> {
  const id = request.headers.get("x-campaign");
  const email = id && (await sessionEmail(request, env));
  if (!email) return null;
  const row = await env.DB.prepare("SELECT campaign.id AS id FROM saved_campaign JOIN campaign ON campaign.id = saved_campaign.campaign_id WHERE campaign.id = ? AND email = ? AND deleted_at IS NULL").bind(id, email).first<{ id: string }>();
  return row?.id ?? null;
}

// Never moves a Campaign from one address to another, so a leaked GM link cannot take it away.
export const saveStatement = (env: Env, campaignId: string, email: string) =>
  env.DB.prepare("INSERT INTO saved_campaign (campaign_id, email, saved_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").bind(campaignId, email, Date.now());

const savedTo = async (env: Env, campaignId: string) =>
  (await env.DB.prepare("SELECT email FROM saved_campaign WHERE campaign_id = ?").bind(campaignId).first<{ email: string }>())?.email ?? null;

// The Campaign or adventure the caller may save: by its GM or adventure link, or because it is already theirs.
async function heldCampaign(request: Request, env: Env): Promise<string | null> {
  const token = request.headers.get("x-link-token");
  if (!token) return savedCampaignId(request, env);
  const row = await env.DB.prepare(
    "SELECT id FROM campaign WHERE deleted_at IS NULL AND id IN " +
      "(SELECT campaign_id FROM link WHERE token_hash = ?1 AND kind = 'gm' UNION ALL SELECT campaign_id FROM solo_adventure WHERE token_hash = ?1)",
  )
    .bind(await hashToken(token))
    .first<{ id: string }>();
  return row?.id ?? null;
}

// Shown to anyone with the GM link, so a leaked link does not also give away the address.
const mask = (email: string) => `${email[0]}***${email.slice(email.lastIndexOf("@"))}`;

// ---- Signing in ----

async function readEmail(request: Request): Promise<string | null> {
  const text = await request.text();
  if (text.length > 1024) return null;
  try {
    const { email } = JSON.parse(text) as { email?: unknown };
    if (typeof email !== "string") return null;
    const address = email.trim().toLowerCase();
    return address.length <= 254 && /^[^\s@<>(),;:"\\[\]]+@[^\s@<>(),;:"\\[\]]+\.[^\s@<>(),;:"\\[\]]+$/.test(address) ? address : null;
  } catch {
    return null;
  }
}

// Counts the email against the limits, in one statement so that parallel requests cannot pass them together.
async function allowSend(env: Env, email: string): Promise<"yes" | "address" | "day"> {
  const now = Date.now();
  const known = await env.DB.prepare("SELECT 1 FROM saved_campaign WHERE email = ? LIMIT 1").bind(email).first();
  const kind = known ? "known" : "new";
  const hash = await hashToken(email);
  const lastHour = "(SELECT COUNT(*) FROM sign_in_send WHERE email_hash = ?2 AND sent_at > ?4)";
  const row = await env.DB.prepare(
    `INSERT INTO sign_in_send (kind, email_hash, sent_at) SELECT ?1, ?2, ?3 WHERE ${lastHour} < ?5 AND ` +
      "(SELECT COUNT(*) FROM sign_in_send WHERE kind = ?1 AND sent_at > ?6) < ?7 RETURNING 1",
  )
    .bind(kind, hash, now, now - HOUR_MS, PER_ADDRESS_PER_HOUR, now - DAY_MS, PER_DAY[kind])
    .first();
  if (row) return "yes";
  const { n } = (await env.DB.prepare("SELECT COUNT(*) AS n FROM sign_in_send WHERE email_hash = ? AND sent_at > ?").bind(hash, now - HOUR_MS).first<{ n: number }>())!;
  return n >= PER_ADDRESS_PER_HOUR ? "address" : "day";
}

async function send(env: Env, to: string, subject: string, text: string): Promise<boolean> {
  try {
    const res = await fetch(`${env.RESEND_API_URL ?? "https://api.resend.com"}/emails`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        "content-type": "application/json",
        "user-agent": "terminal-state", // Resend refuses requests without one
      },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
    });
    if (!res.ok) console.error(`Resend answered ${res.status}`); // never the address or the link
    return res.ok;
  } catch {
    console.error("Resend could not be reached");
    return false;
  }
}

// With a GM or adventure link in x-link-token, signing in also saves that Campaign or adventure.
async function requestSignIn(request: Request, env: Env): Promise<Response> {
  if (!env.RESEND_API_KEY) return error(503, NOT_SET_UP);
  const email = await readEmail(request);
  if (!email) return error(400, "Enter a valid email address");
  let campaignId: string | null = null;
  if (request.headers.get("x-link-token")) {
    campaignId = await heldCampaign(request, env);
    if (!campaignId) return error(401, "Unknown link token");
  }
  const allowed = await allowSend(env, email);
  if (allowed === "address") return error(429, "Three emails were sent to that address in the last hour. Use the newest one, or try again later");
  if (allowed === "day") {
    // Refusing here would tell a stranger which addresses have something saved, as those have their own allowance.
    console.error("The daily sign-in email limit was reached");
    return Response.json({ ok: true }, { status: 202 });
  }
  const token = newToken();
  await env.DB.prepare("INSERT INTO sign_in_token (token_hash, email, campaign_id, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await hashToken(token), email, campaignId, Date.now() + LINK_MS)
    .run();
  // Goes to an address nobody has proved they own, so it carries no text a stranger could choose, such as a name.
  const sent = await send(
    env,
    email,
    "Sign in to Terminal State",
    `Use this link to sign in to Terminal State. It works once, for 15 minutes:\n${new URL(request.url).origin}/#signin=${token}\n\n` +
      "If you did not ask for this, ignore it. Nothing happens unless the link is used.\n",
  );
  return sent ? Response.json({ ok: true }, { status: 202 }) : error(502, "The email could not be sent. Try again later");
}

// The page calls this from a button, not on load, so a mail scanner that opens the link does not use it up.
async function signIn(request: Request, env: Env): Promise<Response> {
  // Deletes the token as it reads it, so it works once even if two requests race.
  const used = await env.DB.prepare("DELETE FROM sign_in_token WHERE token_hash = ? AND expires_at > ? RETURNING email, campaign_id AS campaignId")
    .bind(await hashToken(request.headers.get("x-link-token") ?? ""), Date.now())
    .first<{ email: string; campaignId: string | null }>();
  if (!used) return error(401, "This sign-in link has expired or was already used");
  const token = newToken();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken(token), used.email, Date.now() + SESSION_DAYS * DAY_MS),
    ...(used.campaignId ? [saveStatement(env, used.campaignId, used.email)] : []),
  ]);
  return Response.json({ email: used.email }, { headers: { "set-cookie": cookie(token, SESSION_DAYS * 86_400) } });
}

async function signOut(request: Request, env: Env): Promise<Response> {
  const token = sessionToken(request);
  if (token) await env.DB.prepare("DELETE FROM session WHERE token_hash = ?").bind(await hashToken(token)).run();
  return new Response(null, { status: 204, headers: { "set-cookie": cookie("", 0) } });
}

async function describeSession(request: Request, env: Env): Promise<Response> {
  const available = Boolean(env.RESEND_API_KEY);
  const email = await sessionEmail(request, env);
  if (!email) return Response.json({ available, email: null, solo: false, referee: false, saved: [] });
  const { results } = await env.DB.prepare(
    "SELECT campaign.id AS id, campaign.name AS name, CASE WHEN solo_adventure.campaign_id IS NULL THEN 'campaign' ELSE 'solo' END AS kind, " +
      "campaign.created_at AS createdAt, party_view AS partyView, archived_at AS archivedAt, campaign.deleted_at AS deletedAt, " +
      "(SELECT COUNT(*) FROM character WHERE campaign_id = campaign.id AND deleted_at IS NULL) AS characters FROM saved_campaign JOIN campaign ON campaign.id = saved_campaign.campaign_id " +
      "LEFT JOIN solo_adventure ON solo_adventure.campaign_id = campaign.id WHERE saved_campaign.email = ? ORDER BY campaign.created_at DESC, campaign.id",
  )
    .bind(email)
    .all<{ partyView: number }>();
  return Response.json({ available, email, solo: maySolo(env, email), referee: mayReferee(env, email), saved: results.map((c) => ({ ...c, partyView: c.partyView === 1 })) });
}

// ---- Saving a Campaign or adventure to an address ----

async function handleSaved(request: Request, env: Env): Promise<Response> {
  const campaignId = await heldCampaign(request, env);
  if (!campaignId) return error(401, "Unknown link token");
  const email = await sessionEmail(request, env);
  if (request.method === "PUT" || request.method === "DELETE") {
    if (!email) return error(401, "Sign in first");
    if (request.method === "PUT") await saveStatement(env, campaignId, email).run();
    const owner = await savedTo(env, campaignId);
    if (owner && owner !== email) return error(409, "This is already in someone else's campaigns");
    if (request.method === "DELETE") await env.DB.prepare("DELETE FROM saved_campaign WHERE campaign_id = ? AND email = ?").bind(campaignId, email).run();
  }
  const owner = await savedTo(env, campaignId);
  return Response.json({ available: Boolean(env.RESEND_API_KEY), email, savedTo: owner && mask(owner), mine: owner !== null && owner === email });
}

// ---- Archiving and deleting (ADR 0011) ----

// Only for the person whose list it is on: a GM or adventure link alone cannot do this, as links get shared.
async function setState(request: Request, env: Env, campaignId: string): Promise<Response> {
  const email = await sessionEmail(request, env);
  if (!email) return error(401, "Sign in first");
  let state: unknown;
  try {
    state = (JSON.parse(await request.text()) as { state?: unknown }).state;
  } catch {
    return error(400, "Body must be JSON");
  }
  if (state !== "active" && state !== "archived" && state !== "deleted") return error(400, "state must be active, archived or deleted");
  const own = "(SELECT campaign_id FROM saved_campaign WHERE campaign_id = ?2 AND email = ?3)";
  const when = (on: boolean) => (on ? Date.now() : null);
  // Asked for twice, a delete keeps its first date.
  const [marked] = await env.DB.batch([
    env.DB.prepare(`UPDATE campaign SET deleted_at = IIF(?1 IS NULL, NULL, COALESCE(deleted_at, ?1)) WHERE id IN ${own} RETURNING id`).bind(when(state === "deleted"), campaignId, email),
    ...(state === "deleted" ? [] : [env.DB.prepare("UPDATE saved_campaign SET archived_at = ?1 WHERE campaign_id = ?2 AND email = ?3").bind(when(state === "archived"), campaignId, email)]),
  ]);
  return marked.results.length ? new Response(null, { status: 204 }) : error(404, "Not found");
}

// Returns null if the request is not one of ours.
export async function handleAccount(request: Request, env: Env, pathname: string): Promise<Response | null> {
  const state = /^\/api\/saved\/([A-Za-z0-9-]+)$/.exec(pathname);
  if (state && request.method === "PUT") return setState(request, env, state[1]);
  switch (`${request.method} ${pathname}`) {
    case "POST /api/sign-in/email":
      return requestSignIn(request, env);
    case "POST /api/sign-in":
      return signIn(request, env);
    case "GET /api/session":
      return describeSession(request, env);
    case "DELETE /api/session":
      return signOut(request, env);
    case "GET /api/saved":
    case "PUT /api/saved":
    case "DELETE /api/saved":
      return handleSaved(request, env);
    default:
      return null;
  }
}

export async function purgeSignIn(env: Env, now: number): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sign_in_token WHERE expires_at <= ?").bind(now),
    env.DB.prepare("DELETE FROM session WHERE expires_at <= ?").bind(now),
    env.DB.prepare("DELETE FROM sign_in_send WHERE sent_at <= ?").bind(now - DAY_MS),
  ]);
}
