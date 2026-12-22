// GM link recovery by email (ADR 0004). Links are stored hashed, so a lost GM link cannot be sent
// again: a GM proves they hold the Campaign's confirmed address and makes a new one.
//
// The GM link itself is never emailed, because the mail provider keeps a copy of what it sends.
// Emails carry a token that expires and works once, in the URL fragment (ADR 0003).
import { hashToken, newToken } from "./tokens";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const CONFIRM_MS = DAY_MS;
const SIGN_IN_MS = 15 * 60_000;

// Resend's free plan stops at 100 emails a day. Each kind has its own allowance, so nobody can use up
// the sign-in emails by asking for confirmations, which may go to any address.
const PER_DAY = { confirm: 40, signin: 50 } as const;
const PER_ADDRESS_PER_HOUR = 3;
const PER_CAMPAIGN_PER_DAY = 5;

type EmailKind = keyof typeof PER_DAY;

const error = (status: number, message: string) => Response.json({ error: message }, { status });
const NOT_SET_UP = "Email is not set up on this site";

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

// The dashboard shows this, so a leaked GM link does not also give away the GM's address.
function mask(email: string): string {
  const at = email.lastIndexOf("@");
  return `${email[0]}***${email.slice(at)}`;
}

// Counts the email against the limits, in one statement so that parallel requests cannot pass them together.
async function withinLimits(env: Env, kind: EmailKind, email: string, campaignId: string | null): Promise<boolean> {
  const now = Date.now();
  const row = await env.DB.prepare(
    "INSERT INTO recovery_send (kind, email_hash, campaign_id, sent_at) SELECT ?1, ?2, ?3, ?4 WHERE " +
      "(SELECT COUNT(*) FROM recovery_send WHERE kind = ?1 AND email_hash = ?2 AND sent_at > ?5) < ?6 AND " +
      "(SELECT COUNT(*) FROM recovery_send WHERE kind = ?1 AND sent_at > ?7) < ?8 AND " +
      "(SELECT COUNT(*) FROM recovery_send WHERE campaign_id = ?3 AND sent_at > ?7) < ?9 RETURNING 1 AS ok",
  )
    .bind(kind, await hashToken(email), campaignId, now, now - HOUR_MS, PER_ADDRESS_PER_HOUR, now - DAY_MS, PER_DAY[kind], PER_CAMPAIGN_PER_DAY)
    .first();
  return row !== null;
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

async function storeToken(env: Env, kind: "confirm" | "signin" | "session", email: string, campaignId: string | null, lifetime: number) {
  const token = newToken();
  await env.DB.prepare("INSERT INTO recovery_token (token_hash, kind, email, campaign_id, expires_at) VALUES (?, ?, ?, ?, ?)")
    .bind(await hashToken(token), kind, email, campaignId, Date.now() + lifetime)
    .run();
  return token;
}

// Deletes the token as it reads it, so it works once even if two requests race.
async function useToken(request: Request, env: Env, kind: "confirm" | "signin") {
  return env.DB.prepare("DELETE FROM recovery_token WHERE token_hash = ? AND kind = ? AND expires_at > ? RETURNING email, campaign_id AS campaignId")
    .bind(await hashToken(request.headers.get("x-link-token") ?? ""), kind, Date.now())
    .first<{ email: string; campaignId: string | null }>();
}

// ---- With a GM link: the Campaign's recovery address ----

async function emailState(env: Env, campaignId: string): Promise<Response> {
  const row = await env.DB.prepare(
    "SELECT (SELECT email FROM recovery_email WHERE campaign_id = ?1) AS email, " +
      "(SELECT email FROM recovery_token WHERE campaign_id = ?1 AND kind = 'confirm' AND expires_at > ?2) AS pending",
  )
    .bind(campaignId, Date.now())
    .first<{ email: string | null; pending: string | null }>();
  return Response.json({
    available: Boolean(env.RESEND_API_KEY),
    email: row?.email ? mask(row.email) : null,
    pending: row?.pending ? mask(row.pending) : null,
  });
}

// The address only counts once its owner confirms it; until then a confirmed one stays in place.
async function setEmail(request: Request, env: Env, campaignId: string): Promise<Response> {
  if (!env.RESEND_API_KEY) return error(503, NOT_SET_UP);
  const email = await readEmail(request);
  if (!email) return error(400, "A valid email address is required");
  if (!(await withinLimits(env, "confirm", email, campaignId))) return error(429, "Too many confirmation emails. Try again later");
  await env.DB.prepare("DELETE FROM recovery_token WHERE campaign_id = ?").bind(campaignId).run();
  const token = await storeToken(env, "confirm", email, campaignId, CONFIRM_MS);
  // Goes to an address nobody has proved they own, so it carries no text a stranger could choose,
  // such as the Campaign's name.
  const sent = await send(
    env,
    email,
    "Confirm your recovery email",
    "Someone running a Campaign on Terminal State wants to use this address to recover their GM link.\n\n" +
      `If that was you, confirm it here within 24 hours:\n${new URL(request.url).origin}/#confirm=${token}\n\n` +
      "If it was not you, ignore this email and the address will not be used.\n",
  );
  if (!sent) {
    await env.DB.prepare("DELETE FROM recovery_token WHERE campaign_id = ?").bind(campaignId).run();
    return error(502, "The confirmation email could not be sent");
  }
  return emailState(env, campaignId);
}

async function removeEmail(env: Env, campaignId: string): Promise<Response> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM recovery_email WHERE campaign_id = ?").bind(campaignId),
    env.DB.prepare("DELETE FROM recovery_token WHERE campaign_id = ?").bind(campaignId),
  ]);
  return new Response(null, { status: 204 });
}

// index.ts has checked that the caller holds a GM link of this Campaign.
export async function handleRecoveryEmail(request: Request, env: Env, campaignId: string): Promise<Response> {
  if (request.method === "GET") return emailState(env, campaignId);
  if (request.method === "PUT") return setEmail(request, env, campaignId);
  if (request.method === "DELETE") return removeEmail(env, campaignId);
  return error(404, "Not found");
}

// ---- Without a GM link ----

async function confirmEmail(request: Request, env: Env): Promise<Response> {
  const used = await useToken(request, env, "confirm");
  if (!used) return error(401, "This link has expired or was already used");
  await env.DB.prepare(
    "INSERT INTO recovery_email (campaign_id, email, confirmed_at) VALUES (?, ?, ?) " +
      "ON CONFLICT (campaign_id) DO UPDATE SET email = excluded.email, confirmed_at = excluded.confirmed_at",
  )
    .bind(used.campaignId, used.email, Date.now())
    .run();
  return Response.json({ email: mask(used.email) });
}

async function sendSignIn(env: Env, email: string, origin: string): Promise<void> {
  const known = await env.DB.prepare("SELECT 1 AS ok FROM recovery_email WHERE email = ? LIMIT 1").bind(email).first();
  if (!known || !(await withinLimits(env, "signin", email, null))) return;
  const token = await storeToken(env, "signin", email, null, SIGN_IN_MS);
  await send(
    env,
    email,
    "Recover your GM link",
    "Use this link to see your Campaigns on Terminal State and make a new GM link. It works once, for 15 minutes:\n" +
      `${origin}/#recover=${token}\n\n` +
      "If you did not ask for this, ignore it. Your GM links have not changed.\n",
  );
}

// Answers the same, and as fast, whether or not the address is known: all the work happens afterwards.
async function requestSignIn(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!env.RESEND_API_KEY) return error(503, NOT_SET_UP);
  const email = await readEmail(request);
  if (!email) return error(400, "A valid email address is required");
  ctx.waitUntil(sendSignIn(env, email, new URL(request.url).origin));
  return Response.json({ ok: true }, { status: 202 });
}

// The page calls this from a button, not on load, so a mail scanner that opens the link does not use it up.
async function signIn(request: Request, env: Env): Promise<Response> {
  const used = await useToken(request, env, "signin");
  if (!used) return error(401, "This link has expired or was already used");
  const session = await storeToken(env, "session", used.email, null, SIGN_IN_MS);
  const { results } = await env.DB.prepare(
    "SELECT campaign.id AS id, campaign.name AS name, campaign.created_at AS createdAt FROM recovery_email " +
      "JOIN campaign ON campaign.id = recovery_email.campaign_id WHERE recovery_email.email = ? ORDER BY campaign.created_at, campaign.id",
  )
    .bind(used.email)
    .all();
  return Response.json({ session, campaigns: results });
}

// Replaces the hash in one UPDATE, as re-issuing does: the old GM link stops working at once.
async function recoverGmLink(request: Request, env: Env, campaignId: string): Promise<Response> {
  const session = await env.DB.prepare("SELECT email FROM recovery_token WHERE token_hash = ? AND kind = 'session' AND expires_at > ?")
    .bind(await hashToken(request.headers.get("x-link-token") ?? ""), Date.now())
    .first<{ email: string }>();
  if (!session) return error(401, "This page has expired. Ask for a new link");
  const token = newToken();
  const row = await env.DB.prepare(
    "UPDATE link SET token_hash = ? WHERE kind = 'gm' AND campaign_id = (SELECT campaign_id FROM recovery_email WHERE campaign_id = ? AND email = ?) RETURNING 1 AS ok",
  )
    .bind(await hashToken(token), campaignId, session.email)
    .first();
  if (!row) return error(404, "Not found");
  return Response.json({ gmLink: `${new URL(request.url).origin}/#gm=${token}` });
}

// Returns null if the path is not one of ours.
export async function handleRecovery(request: Request, env: Env, ctx: ExecutionContext, pathname: string): Promise<Response | null> {
  if (request.method !== "POST") return null;
  if (pathname === "/api/recovery/confirm") return confirmEmail(request, env);
  if (pathname === "/api/recovery/request") return requestSignIn(request, env, ctx);
  if (pathname === "/api/recovery/sign-in") return signIn(request, env);
  const recover = /^\/api\/recovery\/campaigns\/([A-Za-z0-9-]+)\/gm-link$/.exec(pathname);
  return recover ? recoverGmLink(request, env, recover[1]) : null;
}

export async function purgeRecovery(env: Env, now: number): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM recovery_token WHERE expires_at <= ?").bind(now),
    env.DB.prepare("DELETE FROM recovery_send WHERE sent_at <= ?").bind(now - DAY_MS),
  ]);
}
