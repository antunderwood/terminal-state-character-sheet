// Solo adventures: PROXIE questions, both Game Meters, and the journal of events, scenes and notes. Only a signed-in address
// in SOLO_EMAILS can create an adventure, because the rulebook's tables are sent to whoever plays one. Its
// secret link opens it, or signing in with that address.
import { ACCOUNT_SCRIPT } from "./account-script";
import { isJournalDoc, storyMarkdown, type DocNode, type Item } from "./journal";
import page from "./solo-page.html";
import { SECTORS } from "./sectors";
import { CONFIDENCES, MAX_METER, METERS, STRANGER_LEVEL, checkTwist, diceFor, isNo, pushDie, readPush, readQuery, relevantMeter, rollDie, searchKeywords, stepDown, type Confidence, type Meter, type Meters, type QueryRoll, type TwistRoll } from "./proxie";
import type { DieSize } from "./roll";
import { random } from "./rolls";
import { maySolo, savedCampaignId, saveStatement, sessionEmail } from "./account";
import { hashToken, newToken } from "./tokens";

const MAX_BODY_CHARS = 4096;
const MAX_NAME_CHARS = 100;
const MAX_QUESTION_CHARS = 500;
const MAX_NOTE_CHARS = 100_000;
const MAX_ITEM_CHARS = 300;
const MAX_ITEMS = 200;
const LOG_LIMIT = 2000; // the page shows this many events; Markdown has them all

type Adventure = Meters & { id: string; name: string; openEventId: string | null; seq: number };
type EventKind = "query" | "push" | "accept" | "meters" | "keywords" | "scene";
type Query = QueryRoll & { question: string; confidence: Confidence; judged: Confidence; meter: Meter; typed: boolean; open: boolean; twist: TwistRoll | null; check?: true };

const error = (status: number, message: string) => Response.json({ error: message }, { status });

export const isSoloPath = (pathname: string) => pathname === "/api/solo" || pathname.startsWith("/api/solo/");

export function serveSoloPage(): Response {
  return new Response(page.replace("/* account script */", () => ACCOUNT_SCRIPT), {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" },
  });
}

async function readBody(request: Request, limit = MAX_BODY_CHARS): Promise<Record<string, unknown> | Response> {
  const text = await request.text();
  if (text.length > limit) return error(413, "Request too large");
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

async function readStory(env: Env, adventure: Adventure, limit: number) {
  const [events, notes, items] = await env.DB.batch<any>([
    env.DB.prepare("SELECT id, seq, kind, data, created_at AS createdAt FROM solo_event WHERE campaign_id = ? ORDER BY seq DESC LIMIT ?").bind(adventure.id, limit),
    env.DB.prepare("SELECT after_seq AS afterSeq, content, rev FROM solo_note WHERE campaign_id = ? ORDER BY after_seq").bind(adventure.id),
    env.DB.prepare("SELECT id, list, text, done FROM solo_item WHERE campaign_id = ? ORDER BY created_at, rowid").bind(adventure.id),
  ]);
  return {
    events: (events.results as { id: string; seq: number; kind: EventKind; data: string; createdAt: number }[]).reverse().map((e) => ({ ...e, data: JSON.parse(e.data) })),
    notes: (notes.results as { afterSeq: number; content: string; rev: number }[]).map((n) => ({ ...n, content: JSON.parse(n.content) as DocNode })),
    items: (items.results as (Omit<Item, "done"> & { id: string; done: number })[]).map((i) => ({ ...i, done: i.done === 1 })),
  };
}

async function loadAdventure(env: Env, adventure: Adventure): Promise<Response> {
  const { id, name, surveillance, survival, openEventId, seq } = adventure;
  return Response.json({ id, name, surveillance, survival, openEventId, seq, sectors: SECTORS, ...(await readStory(env, adventure, LOG_LIMIT)) });
}

async function markdown(env: Env, adventure: Adventure): Promise<Response> {
  return Response.json({ markdown: storyMarkdown({ ...adventure, ...(await readStory(env, adventure, -1)) }) });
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

// Each scene has one Check: does it start the way you expect? (p.17)
async function needsCheck(env: Env, adventure: Adventure): Promise<boolean> {
  const row = await env.DB.prepare(
    "SELECT kind FROM solo_event WHERE campaign_id = ? AND (kind = 'scene' OR (kind = 'query' AND json_extract(data, '$.check') = 1)) ORDER BY seq DESC LIMIT 1",
  )
    .bind(adventure.id)
    .first<{ kind: EventKind }>();
  return row?.kind === "scene";
}

async function ask(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  if (adventure.openEventId) return error(409, "Accept or push the last answer first");
  const question = readQuestion(body.question);
  if (question instanceof Response) return question;
  const judged = body.confidence as Confidence;
  if (!CONFIDENCES.includes(judged)) return error(400, `confidence must be one of ${CONFIDENCES.join(", ")}`);
  const choice = body.meter as Meter | "higher";
  if (choice !== "higher" && !METERS.includes(choice)) return error(400, "meter must be surveillance, survival or higher");
  for (const flag of ["stranger", "changed", "check"]) {
    if (body[flag] != null && typeof body[flag] !== "boolean") return error(400, `${flag} must be true or false`);
  }
  if (body.check === true) {
    if (!(await needsCheck(env, adventure))) return error(409, "This scene has had its Check");
  } else if (body.changed !== true && (await alreadyAsked(env, adventure, "query", question))) return repeated();
  const confidence = body.stranger === true && adventure.surveillance >= STRANGER_LEVEL ? stepDown(judged) : judged;
  const sizes = diceFor(confidence);
  const values = rollOrTyped(sizes, body.typed);
  if (values instanceof Response) return values;
  const read = readQuery(sizes, values);
  const meter = relevantMeter(choice, adventure);
  // Only the final die is checked for a twist, so a NO that can be pushed waits (ruling in the spec).
  const open = isNo(read.answer) && pushDie(confidence) !== null;
  const twist = open ? null : checkTwist(read.value, meter, adventure, random);
  const query: Query = { question, confidence, judged, meter, typed: body.typed != null, ...read, open, twist, ...(body.check === true ? { check: true as const } : {}) };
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
  const before = { surveillance: adventure.surveillance, survival: adventure.survival };
  if (body.sector !== undefined) {
    const sector = SECTORS.find((s) => s.number === body.sector);
    if (!sector) return error(400, "Unknown sector");
    const { number, name, surveillance, survival } = sector;
    return record(env, adventure, "meters", { from: before, to: { surveillance, survival }, sector: { number, name } }, { meters: { surveillance, survival } });
  }
  const to = { surveillance: body.surveillance ?? adventure.surveillance, survival: body.survival ?? adventure.survival };
  if (!METERS.every((m) => Number.isInteger(to[m]) && (to[m] as number) >= 0 && (to[m] as number) <= MAX_METER)) {
    return error(400, `Meters must be whole numbers from 0 to ${MAX_METER}`);
  }
  return record(env, adventure, "meters", { from: before, to }, { meters: to as Meters });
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

function readText(value: unknown, field: string, max: number): string | Response {
  const text = typeof value === "string" ? value.trim() : "";
  return text && text.length <= max ? text : error(400, `${field} must be 1 to ${max} characters`);
}

async function startScene(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  if (adventure.openEventId) return error(409, "Accept or push the last answer first");
  const title = readText(body.title, "title", MAX_NAME_CHARS);
  return title instanceof Response ? title : record(env, adventure, "scene", { title });
}

// rev is the version the writer started from, 0 for a new note. If another tab saved first, nothing is overwritten.
async function saveNote(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  const { afterSeq, content, rev } = body;
  if (!Number.isInteger(afterSeq) || (afterSeq as number) < 0 || (afterSeq as number) > adventure.seq) return error(400, "afterSeq must be the number of an event, or 0");
  if (!Number.isInteger(rev) || (rev as number) < 0) return error(400, "rev must be a whole number");
  if (!isJournalDoc(content)) return error(400, "content must be a journal note");
  const json = JSON.stringify(content);
  const done =
    rev === 0
      ? await env.DB.prepare("INSERT INTO solo_note (campaign_id, after_seq, content, rev, updated_at) VALUES (?, ?, ?, 1, ?) ON CONFLICT DO NOTHING").bind(adventure.id, afterSeq, json, Date.now()).run()
      : await env.DB.prepare("UPDATE solo_note SET content = ?, rev = rev + 1, updated_at = ? WHERE campaign_id = ? AND after_seq = ? AND rev = ?").bind(json, Date.now(), adventure.id, afterSeq, rev).run();
  if (done.meta.changes > 0) return Response.json({ afterSeq, rev: (rev as number) + 1 });
  const row = await env.DB.prepare("SELECT content, rev FROM solo_note WHERE campaign_id = ? AND after_seq = ?").bind(adventure.id, afterSeq).first<{ content: string; rev: number }>();
  return Response.json({ error: "This note was changed in another tab", current: row && { content: JSON.parse(row.content), rev: row.rev } }, { status: 409 });
}

async function addItem(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  if (body.list !== "thread" && body.list !== "cast") return error(400, "list must be thread or cast");
  const text = readText(body.text, "text", MAX_ITEM_CHARS);
  if (text instanceof Response) return text;
  const id = crypto.randomUUID();
  const added = await env.DB.prepare("INSERT INTO solo_item (id, campaign_id, list, text, created_at) SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM solo_item WHERE campaign_id = ?2) < ?6")
    .bind(id, adventure.id, body.list, text, Date.now(), MAX_ITEMS)
    .run();
  if (added.meta.changes === 0) return error(409, `The lists hold ${MAX_ITEMS} lines. Remove some first`);
  return Response.json({ item: { id, list: body.list, text, done: false } }, { status: 201 });
}

async function changeItem(env: Env, adventure: Adventure, id: string, body: Record<string, unknown>): Promise<Response> {
  const text = body.text === undefined ? null : readText(body.text, "text", MAX_ITEM_CHARS);
  if (text instanceof Response) return text;
  if (body.done !== undefined && typeof body.done !== "boolean") return error(400, "done must be true or false");
  const row = await env.DB.prepare("UPDATE solo_item SET text = COALESCE(?, text), done = COALESCE(?, done) WHERE id = ? AND campaign_id = ? RETURNING id, list, text, done")
    .bind(text, body.done === undefined ? null : Number(body.done), id, adventure.id)
    .first<{ id: string; list: string; text: string; done: number }>();
  return row ? Response.json({ item: { ...row, done: row.done === 1 } }) : error(404, "Not found");
}

async function removeItem(env: Env, adventure: Adventure, id: string): Promise<Response> {
  const gone = await env.DB.prepare("DELETE FROM solo_item WHERE id = ? AND campaign_id = ?").bind(id, adventure.id).run();
  return gone.meta.changes > 0 ? Response.json({}) : error(404, "Not found");
}

export async function handleSolo(request: Request, env: Env, pathname: string): Promise<Response> {
  const { method } = request;
  if (pathname === "/api/solo" && method === "POST") return createAdventure(request, env);
  const adventure = await identify(request, env);
  if (adventure instanceof Response) return adventure;
  if (pathname === "/api/solo" && method === "GET") return loadAdventure(env, adventure);
  if (pathname === "/api/solo/markdown" && method === "GET") return markdown(env, adventure);
  const [, part, id = "", verb = ""] = /^\/api\/solo\/([a-z]+)(?:\/([A-Za-z0-9-]+))?(?:\/([a-z]+))?$/.exec(pathname) ?? [];
  const handlers: Record<string, ((body: Record<string, unknown>) => Promise<Response>) | undefined> = {
    "POST queries": (body) => ask(env, adventure, body),
    "POST queries/id/push": (body) => pushQuery(env, adventure, id, body),
    "POST queries/id/accept": () => accept(env, adventure, id),
    "PUT meters": (body) => setMeters(env, adventure, body),
    "POST keywords": (body) => search(env, adventure, body),
    "POST keywords/id/again": () => searchAgain(env, adventure, id),
    "POST scenes": (body) => startScene(env, adventure, body),
    "PUT notes": (body) => saveNote(env, adventure, body),
    "POST items": (body) => addItem(env, adventure, body),
    "PATCH items/id": (body) => changeItem(env, adventure, id, body),
    "DELETE items/id": () => removeItem(env, adventure, id),
  };
  const handler = handlers[`${method} ${part}${id && "/id"}${verb && "/" + verb}`];
  if (!handler) return error(404, "Not found");
  const body = await readBody(request, part === "notes" ? MAX_NOTE_CHARS : MAX_BODY_CHARS);
  return body instanceof Response ? body : handler(body);
}
