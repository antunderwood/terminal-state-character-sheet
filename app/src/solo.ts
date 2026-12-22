// Solo adventures: PROXIE questions, both Game Meters and the event log. Only a signed-in address
// in SOLO_EMAILS can create an adventure, because the rulebook's tables are sent to whoever plays one. Its
// secret link opens it, or signing in with that address.
import { ACCOUNT_SCRIPT } from "./account-script";
import page from "./solo-page.html";
import { CONFIDENCES, MAX_METER, METERS, STRANGER_LEVEL, checkTwist, diceFor, isNo, pushDie, readPush, readQuery, relevantMeter, rollDie, searchKeywords, stepDown, type Confidence, type Meter, type Meters, type QueryRoll, type TwistRoll } from "./proxie";
import type { DieSize } from "./roll";
import { random } from "./rolls";
import { maySolo, savedCampaignId, saveStatement, sessionEmail } from "./account";
import { hashToken, newToken } from "./tokens";

const MAX_BODY_CHARS = 4096;
const MAX_NAME_CHARS = 100;
const MAX_QUESTION_CHARS = 500;
const LOG_LIMIT = 500;

type Adventure = Meters & { id: string; name: string; openEventId: string | null; seq: number };
type EventKind = "query" | "push" | "accept" | "meters" | "keywords";
type Query = QueryRoll & { question: string; confidence: Confidence; judged: Confidence; meter: Meter; typed: boolean; open: boolean; twist: TwistRoll | null };

const error = (status: number, message: string) => Response.json({ error: message }, { status });

export const isSoloPath = (pathname: string) => pathname === "/api/solo" || pathname.startsWith("/api/solo/");

export function serveSoloPage(): Response {
  return new Response(page.replace("/* account script */", () => ACCOUNT_SCRIPT), {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" },
  });
}

async function readBody(request: Request): Promise<Record<string, unknown> | Response> {
  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) return error(413, "Request too large");
  let body: unknown;
  try {
    body = text.trim() === "" ? {} : JSON.parse(text);
  } catch {
    return error(400, "Body must be JSON");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return error(400, "Body must be a JSON object");
  return body as Record<string, unknown>;
}

async function createAdventure(request: Request, env: Env): Promise<Response> {
  const email = await sessionEmail(request, env);
  if (!email) return error(401, "Sign in first");
  if (!maySolo(env, email)) return error(403, "This email address is not on the list for solo play");
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > MAX_NAME_CHARS) return error(400, `name must be 1 to ${MAX_NAME_CHARS} characters`);
  const id = crypto.randomUUID();
  const token = newToken();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO campaign (id, name, created_at) VALUES (?, ?, ?)").bind(id, name, now),
    env.DB.prepare("INSERT INTO solo_adventure (campaign_id, token_hash, created_at) VALUES (?, ?, ?)").bind(id, await hashToken(token), now),
    saveStatement(env, id, email),
  ]);
  return Response.json({ name, link: `${new URL(request.url).origin}/solo#adventure=${token}` }, { status: 201 });
}

async function identify(request: Request, env: Env): Promise<Adventure | Response> {
  const token = request.headers.get("x-link-token");
  // Without a link, a signed-in person opens an adventure saved to their address (see account.ts).
  const saved = token ? null : await savedCampaignId(request, env);
  if (!token && !saved) return error(401, "Missing link token");
  const adventure = await env.DB.prepare(
    "SELECT campaign.id AS id, campaign.name AS name, surveillance, survival, open_event_id AS openEventId, seq " +
      "FROM solo_adventure JOIN campaign ON campaign.id = solo_adventure.campaign_id WHERE token_hash = ?1 OR campaign.id = ?2",
  )
    .bind(token ? await hashToken(token) : null, saved)
    .first<Adventure>();
  return adventure ?? error(401, "Unknown link token");
}

async function loadAdventure(env: Env, adventure: Adventure): Promise<Response> {
  const { results } = await env.DB.prepare(
    "SELECT id, seq, kind, data, created_at AS createdAt FROM solo_event WHERE campaign_id = ? ORDER BY seq DESC LIMIT ?",
  )
    .bind(adventure.id, LOG_LIMIT)
    .all<{ id: string; seq: number; kind: EventKind; data: string; createdAt: number }>();
  const { name, surveillance, survival, openEventId } = adventure;
  return Response.json({ name, surveillance, survival, openEventId, events: results.reverse().map((e) => ({ ...e, data: JSON.parse(e.data) })) });
}

// Writes the event and the state after it together, so the meters always match the log.
async function record(env: Env, adventure: Adventure, kind: EventKind, data: object, change: { meters?: Meters; open?: boolean } = {}): Promise<Response> {
  const id = crypto.randomUUID();
  const seq = adventure.seq + 1;
  const createdAt = Date.now();
  const { surveillance, survival } = change.meters ?? adventure;
  const openEventId = change.open === undefined ? adventure.openEventId : change.open ? id : null;
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO solo_event (id, campaign_id, seq, kind, data, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, adventure.id, seq, kind, JSON.stringify(data), createdAt),
      env.DB.prepare("UPDATE solo_adventure SET surveillance = ?, survival = ?, open_event_id = ?, seq = ? WHERE campaign_id = ?").bind(surveillance, survival, openEventId, seq, adventure.id),
    ]);
  } catch (e) {
    if (/UNIQUE constraint failed: solo_event/.test(String(e))) return error(409, "The adventure changed in another tab");
    throw e;
  }
  return Response.json({ event: { id, seq, kind, data, createdAt }, surveillance, survival, openEventId }, { status: 201 });
}

// Dice rolled here, or typed in from the table.
function rollOrTyped(sizes: DieSize[], typed: unknown): number[] | Response {
  if (typed == null) return sizes.map((size) => rollDie(size, random));
  const ok = Array.isArray(typed) && typed.length === sizes.length && typed.every((v, i) => Number.isInteger(v) && v >= 1 && v <= sizes[i]);
  return ok ? (typed as number[]) : error(400, `typed must be a result for ${sizes.map((s) => "D" + s).join(" and ")}`);
}

function readQuestion(value: unknown): string | Response {
  const question = typeof value === "string" ? value.trim() : "";
  return question && question.length <= MAX_QUESTION_CHARS ? question : error(400, `question must be 1 to ${MAX_QUESTION_CHARS} characters`);
}

// Once asked, the answer is real (p.2). The same words again are refused unless the player says the situation changed.
async function alreadyAsked(env: Env, adventure: Adventure, kind: "query" | "keywords", question: string): Promise<boolean> {
  const plain = (sql: string) => `lower(trim(${sql}, ' ?.!'))`;
  const row = await env.DB.prepare(`SELECT 1 FROM solo_event WHERE campaign_id = ? AND kind = ? AND ${plain("json_extract(data, '$.question')")} = ${plain("?")} LIMIT 1`)
    .bind(adventure.id, kind, question)
    .first();
  return row !== null;
}
const repeated = () => Response.json({ error: "You already asked this, and the answer stands", repeated: true }, { status: 409 });

async function ask(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  if (adventure.openEventId) return error(409, "Accept or push the last answer first");
  const question = readQuestion(body.question);
  if (question instanceof Response) return question;
  const judged = body.confidence as Confidence;
  if (!CONFIDENCES.includes(judged)) return error(400, `confidence must be one of ${CONFIDENCES.join(", ")}`);
  const choice = body.meter as Meter | "higher";
  if (choice !== "higher" && !METERS.includes(choice)) return error(400, "meter must be surveillance, survival or higher");
  for (const flag of ["stranger", "changed"]) {
    if (body[flag] != null && typeof body[flag] !== "boolean") return error(400, `${flag} must be true or false`);
  }
  if (body.changed !== true && (await alreadyAsked(env, adventure, "query", question))) return repeated();
  const confidence = body.stranger === true && adventure.surveillance >= STRANGER_LEVEL ? stepDown(judged) : judged;
  const sizes = diceFor(confidence);
  const values = rollOrTyped(sizes, body.typed);
  if (values instanceof Response) return values;
  const read = readQuery(sizes, values);
  const meter = relevantMeter(choice, adventure);
  // Only the final die is checked for a twist, so a NO that can be pushed waits (ruling in the spec).
  const open = isNo(read.answer) && pushDie(confidence) !== null;
  const twist = open ? null : checkTwist(read.value, meter, adventure, random);
  const query: Query = { question, confidence, judged, meter, typed: body.typed != null, ...read, open, twist };
  return record(env, adventure, "query", query, { open });
}

async function openQuery(env: Env, adventure: Adventure, id: string): Promise<Query | Response> {
  const row = await env.DB.prepare("SELECT data FROM solo_event WHERE id = ? AND campaign_id = ? AND kind = 'query'").bind(id, adventure.id).first<{ data: string }>();
  if (!row) return error(404, "Not found");
  if (adventure.openEventId !== id) return error(409, "This answer stands");
  return JSON.parse(row.data) as Query;
}

async function accept(env: Env, adventure: Adventure, id: string): Promise<Response> {
  const query = await openQuery(env, adventure, id);
  if (query instanceof Response) return query;
  return record(env, adventure, "accept", { queryId: id, twist: checkTwist(query.value, query.meter, adventure, random) }, { open: false });
}

async function pushQuery(env: Env, adventure: Adventure, id: string, body: Record<string, unknown>): Promise<Response> {
  const query = await openQuery(env, adventure, id);
  if (query instanceof Response) return query;
  const size = pushDie(query.confidence) as DieSize; // an open query always has one
  const values = rollOrTyped([size], body.typed);
  if (values instanceof Response) return values;
  const read = readPush(size, values[0]);
  // The twist is checked against the meter as it stood, before a pushed 1 raises it (ruling in the spec).
  const twist = checkTwist(read.value, query.meter, adventure, random);
  const meters = { surveillance: adventure.surveillance, survival: adventure.survival };
  const raised = read.value === 1 && meters[query.meter] < MAX_METER;
  if (raised) meters[query.meter]++;
  return record(env, adventure, "push", { queryId: id, meter: query.meter, typed: body.typed != null, ...read, twist, raised }, { meters, open: false });
}

async function setMeters(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  const to = { surveillance: body.surveillance ?? adventure.surveillance, survival: body.survival ?? adventure.survival };
  if (!METERS.every((m) => Number.isInteger(to[m]) && (to[m] as number) >= 0 && (to[m] as number) <= MAX_METER)) {
    return error(400, `Meters must be whole numbers from 0 to ${MAX_METER}`);
  }
  const from = { surveillance: adventure.surveillance, survival: adventure.survival };
  return record(env, adventure, "meters", { from, to }, { meters: to as Meters });
}

async function search(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  const question = readQuestion(body.question);
  if (question instanceof Response) return question;
  if (body.changed !== true && (await alreadyAsked(env, adventure, "keywords", question))) return repeated();
  return record(env, adventure, "keywords", { question, ...searchKeywords(random), rerollOf: null });
}

// One reroll of a search, no more (p.7).
async function searchAgain(env: Env, adventure: Adventure, id: string): Promise<Response> {
  const row = await env.DB.prepare("SELECT data FROM solo_event WHERE id = ? AND campaign_id = ? AND kind = 'keywords'").bind(id, adventure.id).first<{ data: string }>();
  if (!row) return error(404, "Not found");
  const first = JSON.parse(row.data) as { question: string; rerollOf: string | null };
  const again = await env.DB.prepare("SELECT 1 FROM solo_event WHERE campaign_id = ? AND kind = 'keywords' AND json_extract(data, '$.rerollOf') = ?").bind(adventure.id, id).first();
  if (first.rerollOf || again) return error(409, "A search can be rolled again only once");
  return record(env, adventure, "keywords", { question: first.question, ...searchKeywords(random), rerollOf: id });
}

export async function handleSolo(request: Request, env: Env, pathname: string): Promise<Response> {
  const { method } = request;
  if (pathname === "/api/solo" && method === "POST") return createAdventure(request, env);
  const adventure = await identify(request, env);
  if (adventure instanceof Response) return adventure;
  if (pathname === "/api/solo" && method === "GET") return loadAdventure(env, adventure);
  const action = /^\/api\/solo\/(queries|keywords)\/([A-Za-z0-9-]+)\/(push|accept|again)$/.exec(pathname);
  const route = `${method} ${action ? `${action[1]}/${action[3]}` : pathname.slice("/api/solo/".length)}`;
  if (!["POST queries", "POST queries/push", "POST queries/accept", "PUT meters", "POST keywords", "POST keywords/again"].includes(route)) return error(404, "Not found");
  const body = await readBody(request);
  if (body instanceof Response) return body;
  if (route === "POST queries") return ask(env, adventure, body);
  if (route === "POST queries/push") return pushQuery(env, adventure, action![2], body);
  if (route === "POST queries/accept") return accept(env, adventure, action![2]);
  if (route === "PUT meters") return setMeters(env, adventure, body);
  if (route === "POST keywords") return search(env, adventure, body);
  return searchAgain(env, adventure, action![2]);
}
