// Solo adventures: PROXIE questions, the Game Meters, system Edge, the crew, and the journal of events, scenes and notes. Only a signed-in address
// in SOLO_EMAILS can create an adventure, because the rulebook's tables are sent to whoever plays one. Its
// secret link opens it, or signing in with that address.
import { ACCOUNT_SCRIPT } from "./account-script";
import { insertCharacter } from "./characters";
import { addAdvancement, addToCrew, crewMember, crewName, gained, listCrew, setRemoved, setStyle, type CrewMember } from "./crew";
import { isJournalDoc, rollStory, storyMarkdown, type DocNode, type Item } from "./journal";
import { joinNotes, levelsAgain, levelsWithout, planRemoval, type LoggedEvent, type Note, type Removal } from "./removal";
import { canRepeat, findReroll, levelsOf, newestRolls, takeBack, type Ask, type Levels, type Reroll, type Undo } from "./reroll";
import page from "./solo-page.html";
import sheet from "../../terminal-state-character-sheet.html";
import { TABLE_DICE, mergeNotes, readRange, tableTotal, type Aid, type Secret, type Track } from "./scenario";
import { SECTORS } from "./sectors";
import { POINTS, testPointsOn } from "./test-points";
import { MAX_BACKUP_CHARS, backupOf, readBackup, viewerStory } from "./share";
import { DEBRIEF, PAY_QUESTION, TRIGGERS, payHint } from "./triggers";
import { ARMED_AT, CONFIDENCES, JOB_DICE, MAX_METER, MAX_SENTIENCE, METERS, STRANGER_LEVEL, checkTwist, diceFor, isNo, jobName, jobTarget, ownJob, pushDie, readJob, readPush, readQuery, relevantMeter, rollDie, searchKeywords, shortName, stepDown, stepUp, systemSpend, type Confidence, type JobOffer, type Meter, type Meters, type QueryRoll, type TwistRoll } from "./proxie";
import { DOWNTIME_EVENTS, SUITS, drawEncounter, type Place } from "./encounters";
import { DOCTRINES, EDGE_SPENDS, JOB_LIES, PROFILES, type DoctrineTable, type SpendContext } from "./proxie-tables";
import type { DieSize, RollRequest, RollResult } from "./roll";
import { random, rollAgain, type RollCaller } from "./rolls";
import { maySolo, savedCampaignId, saveStatement, sessionEmail } from "./account";
import { hashToken, newToken } from "./tokens";

const MAX_BODY_CHARS = 4096;
const MAX_NAME_CHARS = 100;
const MAX_QUESTION_CHARS = 500;
const MAX_NOTE_CHARS = 100_000;
const MAX_ITEM_CHARS = 300;
const MAX_DOCTRINE_CHARS = 300;
const MAX_ITEMS = 200;
const MAX_AID_CHARS = 1000;
const MAX_AIDS = 50;
const MAX_EDGE = 99;
const LOG_LIMIT = 2000; // the page shows this many events; Markdown has them all

type Adventure = Meters & { id: string; name: string; openEventId: string | null; seq: number; edge: number; spendDue: number; viewToken: string | null; stopLine: string; stopSeq: number; ask?: Ask }; // ask: the request being answered, if its roll can be made again
const EVENT_KINDS = ["query", "push", "accept", "meters", "keywords", "scene", "edge", "spend", "style", "roll", "job", "decline", "take", "surface", "finish", "doctrine", "close", "debrief", "secret", "track", "table", "downtime"] as const;
type EventKind = (typeof EVENT_KINDS)[number];
type Who = { id: string; name: string };
type Query = QueryRoll & { question: string; confidence: Confidence; judged: Confidence; meter: Meter; typed: boolean; open: boolean; twist: TwistRoll | null; check?: true; by?: Who; styled?: true; edge?: number; twistSpends?: true };

const error = (status: number, message: string) => Response.json({ error: message }, { status });

export const isSoloPath = (pathname: string) => pathname === "/api/solo" || pathname.startsWith("/api/solo/");

// The setting words live in the sheet, which has to work as one file. The solo page explains the same ones: [name, pattern, meaning].
export const SETTING_WORDS = (/const TERMS=lines\(`([^`]+)`\)/.exec(sheet)?.[1] ?? "").split("\n").filter(Boolean).map((line) => line.split("|"));

export function serveSoloPage(env: Env): Response {
  return new Response(page.replace("/* account script */", () => ACCOUNT_SCRIPT).replace("/* setting words */[]", () => JSON.stringify(SETTING_WORDS)).replace("/* test points */[]", () => JSON.stringify(testPointsOn(env) ? POINTS : [])), {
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
  return Response.json({ id, name, link: `${new URL(request.url).origin}/solo#adventure=${token}` }, { status: 201 });
}

async function rename(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  const name = readText(body.name, "name", MAX_NAME_CHARS);
  if (name instanceof Response) return name;
  await env.DB.prepare("UPDATE campaign SET name = ? WHERE id = ?").bind(name, adventure.id).run();
  return Response.json({ name });
}

// One line on where the player stopped and what is next (p.18). Empty takes it away.
async function setStopLine(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  if (typeof body.text !== "string" || body.text.trim().length > MAX_ITEM_CHARS) return error(400, `text must be at most ${MAX_ITEM_CHARS} characters`);
  const row = await env.DB.prepare("UPDATE solo_adventure SET stop_line = ?, stop_seq = seq WHERE campaign_id = ? RETURNING stop_line AS stopLine, stop_seq AS stopSeq").bind(body.text.trim(), adventure.id).first();
  return Response.json(row);
}

// A new adventure from a backup file: the same rule for who may, and a separate copy with ids of its own (ADR 0008).
async function restoreAdventure(request: Request, env: Env): Promise<Response> {
  const email = await sessionEmail(request, env);
  if (!email) return error(401, "Sign in first");
  if (!maySolo(env, email)) return error(403, "This email address is not on the list for solo play");
  const body = await readBody(request, MAX_BACKUP_CHARS);
  if (body instanceof Response) return body;
  const b = readBackup(body, EVENT_KINDS);
  if (!b) return error(400, "This file is not a backup of a solo adventure");
  const id = crypto.randomUUID();
  const token = newToken();
  const now = Date.now();
  // One statement for each table, however long the story: D1 limits how many a request may run.
  const rows = (sql: string, list: object[]) => env.DB.prepare(`${sql} FROM json_each(?2)`).bind(id, JSON.stringify(list));
  const col = (name: string) => `json_extract(value, '$.${name}')`;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO campaign (id, name, created_at) VALUES (?, ?, ?)").bind(id, b.name, now),
    env.DB.prepare("INSERT INTO solo_adventure (campaign_id, token_hash, created_at, surveillance, survival, open_event_id, seq, edge, spend_due, stop_line, stop_seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, await hashToken(token), now, b.surveillance, b.survival, b.openEventId, b.events.length, b.edge, Number(b.spendDue), b.stopLine, b.stopSeq),
    saveStatement(env, id, email),
    ...(await Promise.all(b.crew.map(async (sheet, i) => insertCharacter(env, b.crewIds[i], id, await hashToken(newToken()), sheet)))),
    rows(`INSERT INTO solo_event (id, campaign_id, seq, kind, data, created_at, removed_by) SELECT ${col("id")}, ?1, ${col("seq")}, ${col("kind")}, ${col("data")}, ${col("createdAt")}, ${col("removedBy")}`, b.events),
    rows(`INSERT INTO solo_removed (id, campaign_id, data, created_at) SELECT ${col("id")}, ?1, ${col("data")}, ${now}`, b.removals.map(({ id, ...data }) => ({ id, data }))),
    rows(`INSERT INTO solo_note (campaign_id, after_seq, content, rev, updated_at) SELECT ?1, ${col("afterSeq")}, ${col("content")}, 1, ${now}`, b.notes),
    rows(`INSERT INTO solo_item (id, campaign_id, list, text, attitude, location, done, created_at) SELECT ${col("id")}, ?1, ${col("list")}, ${col("text")}, ${col("attitude")}, ${col("location")}, ${col("done")}, ${now}`, b.items.map((i) => ({ ...i, id: crypto.randomUUID() }))),
    rows(`INSERT INTO solo_aid (id, campaign_id, kind, data, created_at) SELECT ${col("id")}, ?1, ${col("kind")}, ${col("data")}, ${now}`, b.aids.map(({ kind, id: _, ...data }) => ({ id: crypto.randomUUID(), kind, data }))),
  ]);
  return Response.json({ name: b.name, link: `${new URL(request.url).origin}/solo#adventure=${token}` }, { status: 201 });
}

async function backup(env: Env, adventure: Adventure): Promise<Response> {
  const { results } = await env.DB.prepare("SELECT id, sheet FROM character WHERE campaign_id = ? AND deleted_at IS NULL ORDER BY created_at, rowid").bind(adventure.id).all<{ id: string; sheet: string }>();
  const { name, surveillance, survival, edge, openEventId, stopLine, stopSeq } = adventure;
  const story = { name, surveillance, survival, edge, openEventId, stopLine, stopSeq, spendDue: adventure.spendDue === 1, aids: await listAids(env, adventure.id), ...(await readStory(env, adventure, -1, true)), removals: await listRemovals(env, adventure.id) };
  return Response.json(backupOf(story, results.map((c) => ({ id: c.id, sheet: JSON.parse(c.sheet) }))));
}

// ---- The view-only link (ADR 0008) ----
const viewLink = (request: Request, token: string | null) => (token ? `${new URL(request.url).origin}/solo#view=${token}` : null);

async function setShared(request: Request, env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  if (typeof body.on !== "boolean") return error(400, "on (true or false) is required");
  // Asked for twice, it stays the same link. Turned off, it is gone for good.
  const row = await env.DB.prepare("UPDATE solo_adventure SET view_token = IIF(?1, COALESCE(view_token, ?2), NULL) WHERE campaign_id = ?3 RETURNING view_token AS token")
    .bind(Number(body.on), newToken(), adventure.id)
    .first<{ token: string | null }>();
  return Response.json({ viewLink: viewLink(request, row!.token) });
}

async function viewAdventure(request: Request, env: Env): Promise<Response> {
  const adventure = await env.DB.prepare(ADVENTURE + "view_token = ?").bind(request.headers.get("x-link-token") ?? "").first<Adventure>();
  if (!adventure) return error(401, "Unknown link token");
  return Response.json(viewerStory({ ...adventure, crew: await listCrew(env, adventure.id), job: await currentJob(env, adventure.id), aids: await listAids(env, adventure.id), ...(await readStory(env, adventure, -1)) }));
}

const ADVENTURE =
  "SELECT campaign.id AS id, campaign.name AS name, surveillance, survival, open_event_id AS openEventId, seq, edge, spend_due AS spendDue, view_token AS viewToken, stop_line AS stopLine, stop_seq AS stopSeq " +
  "FROM solo_adventure JOIN campaign ON campaign.id = solo_adventure.campaign_id WHERE campaign.deleted_at IS NULL AND ";

async function identify(request: Request, env: Env): Promise<Adventure | Response> {
  const token = request.headers.get("x-link-token");
  // Without a link, a signed-in person opens an adventure saved to their address (see account.ts).
  const saved = token ? null : await savedCampaignId(request, env);
  if (!token && !saved) return error(401, "Missing link token");
  const adventure = await env.DB.prepare(ADVENTURE + "(token_hash = ?1 OR campaign.id = ?2)")
    .bind(token ? await hashToken(token) : null, saved)
    .first<Adventure>();
  return adventure ?? error(401, "Unknown link token");
}

// Who a sheet's calls speak for: the character named in x-character, if this adventure's link or owner may open it.
export async function soloCharacter(request: Request, env: Env, characterId: string) {
  const adventure = await identify(request, env);
  if (adventure instanceof Response || !(await crewMember(env, adventure.id, characterId))) return null;
  return { kind: "edit" as const, name: adventure.name, characterId, campaignId: adventure.id, solo: true as const, meters: { surveillance: adventure.surveillance, survival: adventure.survival } };
}

// A roll or push made on a crew sheet is told in the story too, and the Style it spent goes to the system.
export async function tellRoll(env: Env, caller: { campaignId: string; characterId: string }, response: Response): Promise<Response> {
  if (!response.ok) return response;
  const { id, roller, label, request, result } = (await response.clone().json()) as { id: string; roller: string; label: string; request: RollRequest; result: RollResult };
  const data = { rollId: id, by: { id: caller.characterId, name: roller }, label, ...rollStory(request, result) };
  if (result.push) {
    await env.DB.prepare("UPDATE solo_event SET data = ? WHERE campaign_id = ? AND kind = 'roll' AND json_extract(data, '$.rollId') = ?").bind(JSON.stringify(data), caller.campaignId, id).run();
    return response;
  }
  // The journal may be adding an event at the same moment, so a clash is tried again.
  for (let tries = 0; tries < 5; tries++) {
    const adventure = (await env.DB.prepare(ADVENTURE + "campaign.id = ?").bind(caller.campaignId).first<Adventure>())!;
    if (!request.styleSpent) {
      if ((await record(env, adventure, "roll", data)).ok) break;
      continue;
    }
    const edge = Math.min(adventure.edge + request.styleSpent, MAX_EDGE);
    // The sheet shows the new Edge with the roll, because the journal is not on screen there.
    if ((await record(env, adventure, "roll", { ...data, edge }, { edge })).ok) return Response.json({ ...((await response.json()) as object), systemEdge: edge }, { status: response.status });
  }
  return response;
}

// The newest story entry, if it is this sheet roll and nothing has changed since, is rolled again in place: the roll, its
// entry and the Edge it gave. The sheet's own Style and Conditions are the sheet page's to put back, as it set them.
export async function rerollOnSheet(request: Request, env: Env, caller: Extract<RollCaller, { kind: "edit" }>, id: string): Promise<Response> {
  if (request.method !== "POST") return error(405, "Method not allowed");
  const body = await readBody(request);
  if (body instanceof Response) return body;
  if (body.style !== undefined && typeof body.style !== "boolean") return error(400, "style must be true or false");
  const adventure = (await env.DB.prepare(ADVENTURE + "campaign.id = ?").bind(caller.campaignId).first<Adventure>())!;
  const [last] = await newestRolls(env, adventure);
  if (last?.kind !== "roll" || last.data.rollId !== id) return error(409, "Something came after this roll, so it stands");
  const again = await rollAgain(env, caller, id, body.style === true);
  if (again instanceof Response) return again;
  const { entry, save } = again;
  const { was } = last.undo;
  const spent = entry.request.styleSpent ?? 0;
  const edge = Math.min(was.edge + spent, MAX_EDGE);
  const now: Levels = { ...was, edge, spendDue: edge >= ARMED_AT && was.spendDue };
  const data = { rollId: id, by: last.data.by, label: entry.label, ...rollStory(entry.request, entry.result), ...(spent && { edge }) };
  try {
    await env.DB.batch([
      // seq may not be NULL, so if the journal moved on in between, nothing changes.
      env.DB.prepare("UPDATE solo_adventure SET edge = ?1, spend_due = ?2, seq = IIF(seq = ?3, seq, NULL) WHERE campaign_id = ?4").bind(edge, Number(now.spendDue), adventure.seq, adventure.id),
      env.DB.prepare("UPDATE solo_event SET data = ?, undo = ? WHERE id = ?").bind(JSON.stringify(data), JSON.stringify({ was, now }), last.id),
      save,
    ]);
  } catch (e) {
    if (/NOT NULL constraint failed: solo_adventure.seq/.test(String(e))) return error(409, "Something came after this roll, so it stands");
    throw e;
  }
  return Response.json({ ...entry, ...(spent && { systemEdge: edge }) });
}

// A removed event keeps its place and nothing else, so what was written after it stays where it was. whole: a backup has everything.
async function readStory(env: Env, adventure: { id: string }, limit: number, whole = false) {
  const [events, notes, items] = await env.DB.batch<any>([
    env.DB.prepare("SELECT id, seq, kind, data, created_at AS createdAt, removed_by AS removedBy FROM solo_event WHERE campaign_id = ? ORDER BY seq DESC LIMIT ?").bind(adventure.id, limit),
    env.DB.prepare("SELECT after_seq AS afterSeq, content, rev FROM solo_note WHERE campaign_id = ? ORDER BY after_seq").bind(adventure.id),
    env.DB.prepare("SELECT id, list, text, attitude, location, done FROM solo_item WHERE campaign_id = ? ORDER BY created_at, rowid").bind(adventure.id),
  ]);
  return {
    events: (events.results as { id: string; seq: number; kind: EventKind; data: string; createdAt: number; removedBy: string | null }[]).reverse().map(({ removedBy, ...e }) => (removedBy && !whole ? { ...e, kind: "removed" as const, data: {} } : { ...e, data: JSON.parse(e.data), ...(removedBy && { removedBy }) })),
    notes: (notes.results as { afterSeq: number; content: string; rev: number }[]).map((n) => ({ ...n, content: JSON.parse(n.content) as DocNode })),
    items: (items.results as (Omit<Item, "done"> & { id: string; done: number })[]).map((i) => ({ ...i, done: i.done === 1 })),
  };
}

async function loadAdventure(request: Request, env: Env, { viewToken, ...adventure }: Adventure): Promise<Response> {
  const crew = await listCrew(env, adventure.id);
  return Response.json({ ...adventure, spendDue: adventure.spendDue === 1, sectors: SECTORS, triggers: TRIGGERS, debrief: DEBRIEF, crew, job: await currentJob(env, adventure.id), aids: await listAids(env, adventure.id), viewLink: viewLink(request, viewToken), removed: await listRemoved(env, adventure.id), reroll: offered(await findReroll(env, adventure)), ...(await readStory(env, adventure, LOG_LIMIT)) });
}

async function markdown(env: Env, adventure: Adventure): Promise<Response> {
  return Response.json({ markdown: storyMarkdown({ ...adventure, crew: await listCrew(env, adventure.id), aids: await listAids(env, adventure.id), ...(await readStory(env, adventure, -1)) }) });
}

// What the page needs to offer it.
const offered = (found: Reroll | null): Reroll | null => found && { seq: found.seq, says: found.says, style: found.style, sizes: found.sizes, plainSizes: found.plainSizes };

// Writes the event and the state after it together, so the meters always match the log.
// spends: this is a moment when an armed system spends (p.12); false once it has. style: a sheet's Style afterwards.
async function record(env: Env, adventure: Adventure, kind: EventKind, data: object, change: { meters?: Meters; open?: boolean; edge?: number; spends?: boolean; style?: { id: string; was: number; now: number }; also?: D1PreparedStatement[]; items?: string[] } = {}): Promise<Response> {
  const id = crypto.randomUUID();
  const seq = adventure.seq + 1;
  const createdAt = Date.now();
  const { surveillance, survival } = change.meters ?? adventure;
  const openEventId = change.open === undefined ? adventure.openEventId : change.open ? id : null;
  const edge = Math.min(change.edge ?? adventure.edge, MAX_EDGE);
  const spendDue = edge >= ARMED_AT && (change.spends ?? adventure.spendDue === 1);
  const { ask } = adventure;
  const now: Levels = { surveillance, survival, edge, spendDue, openEventId };
  const undo: Undo | null = ask || kind === "roll" ? { was: levelsOf(adventure), now, ...(change.style && { style: { id: change.style.id, by: change.style.now - change.style.was } }), ...(change.items && { items: change.items }), ...(ask && { ask }) } : null;
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO solo_event (id, campaign_id, seq, kind, data, created_at, undo) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, adventure.id, seq, kind, JSON.stringify(data), createdAt, undo && JSON.stringify(undo)),
      env.DB.prepare("UPDATE solo_adventure SET surveillance = ?, survival = ?, open_event_id = ?, seq = ?, edge = ?, spend_due = ? WHERE campaign_id = ?").bind(surveillance, survival, openEventId, seq, edge, Number(spendDue), adventure.id),
      ...(change.style ? [setStyle(env, change.style.id, change.style.now)] : []),
      ...(change.also ?? []),
    ]);
  } catch (e) {
    if (/UNIQUE constraint failed: solo_event/.test(String(e))) return error(409, "The adventure changed in another tab");
    throw e;
  }
  return Response.json({ event: { id, seq, kind, data, createdAt }, surveillance, survival, openEventId, edge, spendDue, reroll: ask ? offered(await findReroll(env, { ...adventure, ...now, spendDue: Number(spendDue), seq })) : null, ...(change.style && { crew: await listCrew(env, adventure.id) }) }, { status: 201 });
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
  const row = await env.DB.prepare(`SELECT 1 FROM solo_event WHERE campaign_id = ? AND kind = ? AND removed_by IS NULL AND ${plain("json_extract(data, '$.question')")} = ${plain("?")} LIMIT 1`)
    .bind(adventure.id, kind, question)
    .first();
  return row !== null;
}
const repeated = () => Response.json({ error: "You already asked this, and the answer stands", repeated: true }, { status: 409 });

// The character a request names in "by", or null when it names none.
async function readWho(env: Env, adventure: Adventure, by: unknown): Promise<CrewMember | null | Response> {
  if (by == null) return null;
  return (typeof by === "string" && (await crewMember(env, adventure.id, by))) || error(400, "by must be one of the crew");
}
const who = (member: CrewMember): Who => ({ id: member.id, name: crewName(member) });

// What stops the next question or scene: an answer still open, or a spend the system makes first (p.12).
function blocked(adventure: Adventure): Response | null {
  if (adventure.openEventId) return error(409, "Accept or push the last answer first");
  return adventure.spendDue ? error(409, "The system is armed. Roll what it spends first") : null;
}

// Each scene has one Check: does it start the way you expect? (p.17)
async function needsCheck(env: Env, adventure: Adventure): Promise<boolean> {
  const row = await env.DB.prepare(
    "SELECT kind FROM solo_event WHERE campaign_id = ? AND removed_by IS NULL AND (kind = 'scene' OR (kind = 'query' AND json_extract(data, '$.check') = 1)) ORDER BY seq DESC LIMIT 1",
  )
    .bind(adventure.id)
    .first<{ kind: EventKind }>();
  return row?.kind === "scene";
}

async function ask(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  const stop = blocked(adventure);
  if (stop) return stop;
  const question = readQuestion(body.question);
  if (question instanceof Response) return question;
  const judged = body.confidence as Confidence;
  if (!CONFIDENCES.includes(judged)) return error(400, `confidence must be one of ${CONFIDENCES.join(", ")}`);
  const choice = body.meter as Meter | "higher";
  if (choice !== "higher" && !METERS.includes(choice)) return error(400, "meter must be surveillance, survival or higher");
  for (const flag of ["stranger", "changed", "check", "styled"]) {
    if (body[flag] != null && typeof body[flag] !== "boolean") return error(400, `${flag} must be true or false`);
  }
  if (body.check === true) {
    if (!(await needsCheck(env, adventure))) return error(409, "This scene has had its Check");
  } else if (body.changed !== true && (await alreadyAsked(env, adventure, "query", question))) return repeated();
  const member = await readWho(env, adventure, body.by);
  if (member instanceof Response) return member;
  const plain = body.stranger === true && adventure.surveillance >= STRANGER_LEVEL ? stepDown(judged) : judged;
  const styled = body.styled === true;
  const confidence = styled ? stepUp(plain) : plain;
  if (!confidence) return error(400, "Near certain is already the best odds");
  if (styled) {
    if (!member && (await listCrew(env, adventure.id)).length) return error(400, "Choose who spends the Style");
    if (member && member.style < 1) return error(409, `${crewName(member)} has no Style to spend`);
  }
  const sizes = diceFor(confidence);
  const values = rollOrTyped(sizes, body.typed);
  if (values instanceof Response) return values;
  const read = readQuery(sizes, values);
  const meter = relevantMeter(choice, adventure);
  // Only the final die is checked for a twist, so a NO that can be pushed waits (ruling in the spec).
  const open = isNo(read.answer) && pushDie(confidence) !== null && !styled;
  const twist = open ? null : checkTwist(read.value, meter, adventure, random);
  const edge = Math.min(adventure.edge + Number(styled), MAX_EDGE);
  const query: Query = { question, confidence, judged, meter, typed: body.typed != null, ...read, open, twist, ...(body.check === true && { check: true as const }), ...(member && { by: who(member) }), ...(styled && { styled: true as const, edge }), ...(!open && twistSpends(body.check === true, twist, edge)) };
  const left = member && member.style - Number(styled);
  const now = left !== null && read.style ? gained(left) : left;
  return record(env, adventure, "query", query, { open, edge, ...(!open && spendsAfter(query, twist)), ...(member && now !== null && now !== member.style && { style: { id: member.id, was: member.style, now } }) });
}

// An armed system spends once at the start of a scene, after its Check, and after any later twist (p.12).
// A twist fired by the Check is itself that spend, so nothing more is rolled (p.18).
const spendsAfter = (query: Query, twist: TwistRoll | null) => (!!query.check !== !!twist ? { spends: true } : {});
const twistSpends = (check: boolean | undefined, twist: TwistRoll | null, edge: number) => (check && twist && edge >= ARMED_AT ? { twistSpends: true as const } : {});

async function openQuery(env: Env, adventure: Adventure, id: string): Promise<Query | Response> {
  const row = await env.DB.prepare("SELECT data FROM solo_event WHERE id = ? AND campaign_id = ? AND kind = 'query'").bind(id, adventure.id).first<{ data: string }>();
  if (!row) return error(404, "Not found");
  if (adventure.openEventId !== id) return error(409, "This answer stands");
  return JSON.parse(row.data) as Query;
}

async function accept(env: Env, adventure: Adventure, id: string): Promise<Response> {
  const query = await openQuery(env, adventure, id);
  if (query instanceof Response) return query;
  const twist = checkTwist(query.value, query.meter, adventure, random);
  return record(env, adventure, "accept", { queryId: id, twist, ...twistSpends(query.check, twist, adventure.edge) }, { open: false, ...spendsAfter(query, twist) });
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
  const member = read.style && query.by ? await crewMember(env, adventure.id, query.by.id) : null; // null too if they have left the crew
  return record(env, adventure, "push", { queryId: id, meter: query.meter, typed: body.typed != null, ...read, twist, raised, ...twistSpends(query.check, twist, adventure.edge) }, { meters, open: false, ...spendsAfter(query, twist), ...(member && { style: { id: member.id, was: member.style, now: gained(member.style) } }) });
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

// Edge set by hand: Style spent away from the app, or an empty pool after the job and a downtime scene (p.13).
async function setEdge(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  const { edge } = body;
  if (!Number.isInteger(edge) || (edge as number) < 0 || (edge as number) > MAX_EDGE) return error(400, `edge must be a whole number from 0 to ${MAX_EDGE}`);
  return record(env, adventure, "edge", { from: adventure.edge, to: edge }, { edge: edge as number });
}

// The system's own turn: a D10 on the column for what is going on, paid from the pool (p.12).
async function spend(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  if (adventure.openEventId) return error(409, "Accept or push the last answer first");
  if (!adventure.spendDue) return error(409, "The system has nothing to spend now");
  const context = body.context as SpendContext;
  if (!Object.hasOwn(EDGE_SPENDS, String(context))) return error(400, "context must be sprawl, combat or system");
  const place = (context === "system" ? "net" : (body.place ?? "terminals")) as Place; // which deck an encounter comes from
  if (!Object.hasOwn(SUITS, String(place))) return error(400, `place must be one of ${Object.keys(SUITS).join(", ")}`);
  const sentience = context === "system" ? body.sentience : 0;
  if (!Number.isInteger(sentience) || (sentience as number) < 0 || (sentience as number) > MAX_SENTIENCE) return error(400, `sentience must be the AI's level now, 0 to ${MAX_SENTIENCE}`);
  const values = rollOrTyped([10], body.typed);
  if (values instanceof Response) return values;
  const spent = systemSpend(context, values[0], adventure.edge, sentience as number);
  const edge = adventure.edge - spent.cost;
  const data = { ...spent, typed: body.typed != null, from: adventure.edge, to: edge };
  if (!EDGE_SPENDS[context][spent.roll - 1].draws) return record(env, adventure, "spend", data, { edge, spends: false });
  // Always at random (p.13), and the card moves the meters by what is printed on it (core p.268).
  const { results } = await env.DB.prepare("SELECT json_extract(data, '$.encounter.card') AS card FROM solo_event WHERE campaign_id = ? AND kind = 'spend' AND removed_by IS NULL AND json_extract(data, '$.encounter.card') IS NOT NULL ORDER BY seq").bind(adventure.id).all<{ card: string }>();
  const { text, surveillance, survival, ...encounter } = drawEncounter(place, results.map((r) => r.card), Math.max(1, (await listCrew(env, adventure.id)).length), random);
  const was = { surveillance: adventure.surveillance, survival: adventure.survival };
  const within = (level: number) => Math.min(MAX_METER, Math.max(0, level));
  const meters = { surveillance: within(was.surveillance + surveillance), survival: within(was.survival + survival) };
  return record(env, adventure, "spend", { ...data, text, encounter: { ...encounter, place }, meters: { from: was, to: meters } }, { edge, meters, spends: false });
}

// 1 Style spent on anything the app does not roll, such as a concept talent. The system gains 1 Edge (p.12).
async function spendStyle(env: Env, adventure: Adventure, id: string): Promise<Response> {
  const member = await crewMember(env, adventure.id, id);
  if (!member) return error(404, "Not found");
  if (member.style < 1) return error(409, `${crewName(member)} has no Style to spend`);
  return record(env, adventure, "style", { by: who(member), edge: adventure.edge + 1 }, { edge: adventure.edge + 1, style: { id, was: member.style, now: member.style - 1 } });
}

async function search(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  const question = readQuestion(body.question);
  if (question instanceof Response) return question;
  if (body.changed !== true && (await alreadyAsked(env, adventure, "keywords", question))) return repeated();
  return record(env, adventure, "keywords", { question, ...searchKeywords(random), rerollOf: null });
}

// One reroll of a search, no more (p.7).
async function searchAgain(env: Env, adventure: Adventure, id: string): Promise<Response> {
  const row = await env.DB.prepare("SELECT data FROM solo_event WHERE id = ? AND campaign_id = ? AND kind = 'keywords' AND removed_by IS NULL").bind(id, adventure.id).first<{ data: string }>();
  if (!row) return error(404, "Not found");
  const first = JSON.parse(row.data) as { question: string; rerollOf: string | null };
  const again = await env.DB.prepare("SELECT 1 FROM solo_event WHERE campaign_id = ? AND kind = 'keywords' AND removed_by IS NULL AND json_extract(data, '$.rerollOf') = ?").bind(adventure.id, id).first();
  if (first.rerollOf || again) return error(409, "A search can be rolled again only once");
  return record(env, adventure, "keywords", { question: first.question, ...searchKeywords(random), rerollOf: id });
}

// ---- Jobs (pp.14 to 16) ----
// One at a time: an offer stands until it is taken or turned down, and a job taken lasts until it is finished.
// finished: a job done and not yet debriefed; the next offer closes that chance.
type Job = { id: string; offer: JobOffer; taken: null | { seq: number; lie: { roll: number; text: string }; surfaced: boolean }; finished?: { pay: string } };

// Counts removed entries too: taking one out of the story does not undo the job (ADR 0013).
async function currentJob(env: Env, campaignId: string): Promise<Job | null> {
  const { results } = await env.DB.prepare("SELECT id, seq, kind, data FROM solo_event WHERE campaign_id = ? AND kind IN ('job', 'decline', 'take', 'surface', 'finish', 'debrief') ORDER BY seq DESC LIMIT 5")
    .bind(campaignId)
    .all<{ id: string; seq: number; kind: EventKind; data: string }>();
  if (!results.length || results[0].kind === "decline" || results[0].kind === "debrief") return null;
  const row = results.find((e) => e.kind === "job")!;
  const since = (kind: EventKind) => results.find((e) => e.kind === kind && e.seq > row.seq);
  const offer = JSON.parse(row.data) as JobOffer;
  const take = since("take");
  if (!take) return { id: row.id, offer, taken: null };
  const { lie } = JSON.parse(take.data) as { lie: { roll: number; text: string } };
  return { id: row.id, offer, taken: { seq: take.seq, lie, surfaced: !!since("surface") }, ...(since("finish") && { finished: { pay: payHint(offer.payout.roll, lie.roll) } }) };
}

// Answers with the job as it now stands, and the lists if the job wrote in them.
async function jobEvent(env: Env, adventure: Adventure, kind: EventKind, data: object, change: Parameters<typeof record>[4] = {}): Promise<Response> {
  const response = await record(env, adventure, kind, data, change);
  if (!response.ok) return response;
  return Response.json({ ...((await response.json()) as object), job: await currentJob(env, adventure.id), ...(change.also && { items: (await readStory(env, adventure, 0)).items }) }, { status: 201 });
}

const MAX_ASK_CHARS = 2000;
const MAX_CLIENT_CHARS = 1000;
const MAX_PAYOUT_CHARS = 500;
// The player's own job in place of a rolled one. From here on it is a job like any other.
function readOwnJob(value: unknown): JobOffer | Response {
  const own = (value ?? {}) as Record<string, unknown>;
  const text = (field: string, max: number) => (own[field] === undefined ? "" : typeof own[field] === "string" && own[field].trim().length <= max ? own[field].trim() : null);
  const [ask, client, payout] = [text("ask", MAX_ASK_CHARS), text("client", MAX_CLIENT_CHARS), text("payout", MAX_PAYOUT_CHARS)];
  if (!ask) return error(400, `Say what the job is, in 1 to ${MAX_ASK_CHARS} characters`);
  if (client === null || payout === null) return error(400, `client must be up to ${MAX_CLIENT_CHARS} characters, and payout up to ${MAX_PAYOUT_CHARS}`);
  const sector = own.sector === undefined ? null : SECTORS.find((s) => s.number === own.sector);
  return sector === undefined ? error(400, "Unknown sector") : ownJob(ask, client, sector, payout);
}

async function offerJob(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  const stop = blocked(adventure);
  if (stop) return stop;
  const job = await currentJob(env, adventure.id);
  if (job && !job.finished) return error(409, job.taken ? "Finish the job you have first" : "Take the offer or turn it down first");
  if (body.own !== undefined) {
    const offer = readOwnJob(body.own);
    return offer instanceof Response ? offer : jobEvent(env, adventure, "job", offer);
  }
  const values = rollOrTyped(JOB_DICE, body.typed);
  if (values instanceof Response) return values;
  return jobEvent(env, adventure, "job", { ...readJob(values), typed: body.typed != null });
}

// If no meaning for the target lands, it is rolled once more, but only once (p.15). The offer's own entry changes.
async function rerollTarget(env: Env, adventure: Adventure, job: Job, body: Record<string, unknown>): Promise<Response> {
  if (job.offer.own) return error(409, "Only a rolled job has a target to roll again");
  const values = rollOrTyped([6, 6], body.typed);
  if (values instanceof Response) return values;
  const data = { ...job.offer, target: jobTarget(values[0], values[1]), firstTarget: job.offer.target.word };
  const row = await env.DB.prepare("UPDATE solo_event SET data = ? WHERE id = ? AND json_extract(data, '$.firstTarget') IS NULL RETURNING seq, created_at AS createdAt").bind(JSON.stringify(data), job.id).first<{ seq: number; createdAt: number }>();
  if (!row) return error(409, "The target can be rolled again only once");
  return Response.json({ event: { id: job.id, kind: "job", data, ...row }, dice: values.map((value) => ({ size: 6, value, kind: "base" })) });
}

// Taking it rolls the Lie, puts the client in the Cast and the open questions in Threads (p.16), and can set the meters from the sector.
async function takeJob(env: Env, adventure: Adventure, job: Job, body: Record<string, unknown>): Promise<Response> {
  const stop = blocked(adventure);
  if (stop) return stop;
  if (body.meters !== undefined && typeof body.meters !== "boolean") return error(400, "meters must be true or false");
  const values = rollOrTyped([10], body.typed);
  if (values instanceof Response) return values;
  const { client, location } = job.offer;
  const name = jobName(job.offer);
  const sector = SECTORS.find((s) => s.number === location?.sector);
  if (body.meters === true && !sector) return error(400, "This job has no sector to set the meters from");
  const meters = body.meters === true && sector ? { surveillance: sector.surveillance, survival: sector.survival } : undefined;
  const items = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const also = [
    ...(client.text ? [insertItem(env, adventure, items[0], "cast", `Client: ${job.offer.own ? shortName(client.text) : client.text}`)] : []),
    insertItem(env, adventure, items[1], "thread", `${name}: who is the client, and what do they really want?`),
    insertItem(env, adventure, items[2], "thread", `${name}: why you?`),
  ];
  return jobEvent(env, adventure, "take", { jobId: job.id, lie: { roll: values[0], text: JOB_LIES[values[0] - 1] }, typed: body.typed != null, ...(meters && { meters, from: { surveillance: adventure.surveillance, survival: adventure.survival } }) }, { ...(meters && { meters }), also, items });
}

async function changeJob(env: Env, adventure: Adventure, id: string, verb: "target" | "take" | "decline" | "surface" | "finish" | "debrief", body: Record<string, unknown>): Promise<Response> {
  const job = await currentJob(env, adventure.id);
  if (job?.id !== id) return error(404, "Not found");
  if (verb === "debrief") return job.finished ? debrief(env, adventure, job, body) : error(409, "Finish the job first");
  if (job.finished) return error(409, "This job is finished");
  const onOffer = verb === "target" || verb === "take" || verb === "decline";
  if (onOffer === !!job.taken) return error(409, job.taken ? "You have taken this job" : "Take the job first");
  if (verb === "target") return rerollTarget(env, adventure, job, body);
  if (verb === "take") return takeJob(env, adventure, job, body);
  if (verb === "surface") return job.taken!.surfaced ? error(409, "The lie is already out") : jobEvent(env, adventure, "surface", { jobId: id, lie: job.taken!.lie });
  const data = { jobId: id, ask: job.offer.ask.name, place: job.offer.location?.name ?? "" };
  // Clients remember, so an offer turned down is a thread too (p.14).
  return jobEvent(env, adventure, verb, data, verb === "decline" ? { also: [insertItem(env, adventure, crypto.randomUUID(), "thread", `Turned down: ${jobName(job.offer)}. The client remembers.`)] } : {});
}

// Once per job: the core book's questions, answered by the player, for each character (p.19). The AP and Rep go on the sheets with the story entry. onSheet: they did, which older debriefs left to the player.
async function debrief(env: Env, adventure: Adventure, job: Job, body: Record<string, unknown>): Promise<Response> {
  const crew = await listCrew(env, adventure.id);
  const answers = Array.isArray(body.members) ? (body.members as { id?: unknown; ap?: unknown; rep?: unknown }[]) : [];
  if (!answers.length || answers.length > Math.max(crew.length, 1)) return error(400, "members must hold an answer for each character");
  const yes = (value: unknown, questions: number) => (Array.isArray(value) && new Set(value).size === value.length && value.every((v) => Number.isInteger(v) && v >= 0 && v < questions) ? (value as number[]) : null);
  const members = [];
  for (const answer of answers) {
    const member = crew.find((c) => c.id === answer?.id);
    const ap = yes(answer?.ap, DEBRIEF.ap.length);
    const rep = yes(answer?.rep, DEBRIEF.rep.length);
    if (!ap || !rep || (crew.length && !member)) return error(400, "ap and rep must list the questions answered yes, for characters in the crew");
    members.push({ id: member?.id, name: member ? crewName(member) : "You", ap: ap.length, rep: rep.reduce((sum, i) => sum + DEBRIEF.rep[i].change, 0), ...(member && { onSheet: true }) });
  }
  // Deferred pay still earns nothing, and stays a thread (p.19).
  const owed = job.offer.payout.roll === 9 && job.taken!.lie.roll !== 4 && !answers.some((a) => (a.rep as number[]).includes(PAY_QUESTION));
  const also = members.flatMap((m) => (m.id ? addAdvancement(env, m.id, m.ap, m.rep) : []));
  if (owed) also.push(insertItem(env, adventure, crypto.randomUUID(), "thread", `Deferred pay for ${jobName(job.offer)}. When it arrives: Rep +1.`));
  const response = await jobEvent(env, adventure, "debrief", { jobId: job.id, members }, { also });
  return response.ok ? Response.json({ ...((await response.json()) as object), crew: await listCrew(env, adventure.id) }, { status: 201 }) : response;
}

type LastScene = { seq: number; downtime: boolean; closed: boolean };
async function lastScene(env: Env, campaignId: string): Promise<LastScene | null> {
  const { results } = await env.DB.prepare("SELECT seq, kind, data FROM solo_event WHERE campaign_id = ? AND removed_by IS NULL AND kind IN ('scene', 'close') ORDER BY seq DESC LIMIT 2").bind(campaignId).all<{ seq: number; kind: EventKind; data: string }>();
  const scene = results.find((e) => e.kind === "scene");
  return scene ? { seq: scene.seq, downtime: JSON.parse(scene.data).downtime === true, closed: results[0].kind === "close" } : null;
}

// The Close step (p.18): the meter triggers the scene earned. Any scene can take one entry that lowers a meter: the core lets a
// bribe or a hacked log do it at any time (core p.258). A downtime scene after a finished job empties the system's Edge.
async function closeScene(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  const stop = blocked(adventure);
  if (stop) return stop;
  const scene = await lastScene(env, adventure.id);
  if (!scene || scene.closed) return error(409, scene ? "This scene is closed" : "There is no scene to close");
  const to = { surveillance: adventure.surveillance, survival: adventure.survival };
  const picked: { meter: Meter; text: string; change: number }[] = [];
  const list = body.triggers === undefined ? [] : body.triggers;
  if (!Array.isArray(list) || list.length > 48) return error(400, "triggers must be a list");
  for (const item of list as { meter?: unknown; row?: unknown; change?: unknown }[]) {
    const meter = item?.meter as Meter;
    const trigger = METERS.includes(meter) && Number.isInteger(item.row) ? TRIGGERS[meter][item.row as number] : undefined;
    if (!trigger || !trigger.changes.includes(item.change as number) || picked.some((p) => p.meter === meter && p.text === trigger.text)) return error(400, "Each trigger must be on its table once, with a change the table allows");
    picked.push({ meter, text: trigger.text, change: item.change as number });
  }
  const lowers = picked.filter((p) => p.change < 0).length;
  if (lowers > 1) return error(400, "One recovery per scene");
  for (const p of picked) to[p.meter] += p.change;
  for (const m of METERS) to[m] = Math.min(MAX_METER, Math.max(0, to[m]));
  const job = scene.downtime && (await env.DB.prepare("SELECT kind FROM solo_event WHERE campaign_id = ? AND kind IN ('take', 'finish') AND seq < ? ORDER BY seq DESC LIMIT 1").bind(adventure.id, scene.seq).first<{ kind: EventKind }>());
  const empties = !!job && job.kind === "finish" && adventure.edge > 0;
  const data = { triggers: picked, from: { surveillance: adventure.surveillance, survival: adventure.survival }, to, ...(empties && { emptied: adventure.edge }) };
  return record(env, adventure, "close", data, { meters: to, ...(empties && { edge: 0 }) });
}

// What the quiet looks like (p.18): a D10 on the core book's Downtime Events. It changes nothing by itself.
async function downtimeEvent(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  const stop = blocked(adventure);
  if (stop) return stop;
  const scene = await lastScene(env, adventure.id);
  if (!scene?.downtime || scene.closed) return error(409, "This is for a downtime scene");
  const values = rollOrTyped([10], body.typed);
  if (values instanceof Response) return values;
  return record(env, adventure, "downtime", { ...DOWNTIME_EVENTS[values[0] - 1], roll: values[0], typed: body.typed != null });
}

// How an enemy fights (p.21): rolled on the table for where the scene is, one of the printed profiles, or the player's own three lines (pp.21 and 22).
async function setDoctrine(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  const from = String(body.from);
  const printed = Object.hasOwn(PROFILES, from) ? PROFILES[from as keyof typeof PROFILES] : null;
  if (!printed && from !== "own" && !Object.hasOwn(DOCTRINES, from)) return error(400, "from must be a doctrine table, a printed profile or own");
  const name = body.name == null || body.name === "" ? "" : readText(body.name, "name", MAX_NAME_CHARS);
  if (name instanceof Response) return name;
  if (printed) return record(env, adventure, "doctrine", { ...printed, name: name || printed.name, from });
  if (from === "own") {
    const lines = { prefers: "", breaks: "", never: "" };
    for (const field of ["prefers", "breaks", "never"] as const) {
      const line = readText(body[field], field, MAX_DOCTRINE_CHARS);
      if (line instanceof Response) return line;
      lines[field] = line.replace(/\s+/g, " ");
    }
    return record(env, adventure, "doctrine", { ...lines, name: name || "The opposition", from });
  }
  const values = rollOrTyped([10], body.typed);
  if (values instanceof Response) return values;
  return record(env, adventure, "doctrine", { ...DOCTRINES[from as DoctrineTable][values[0] - 1], name: name || "The opposition", from, roll: values[0], typed: body.typed != null });
}

// ---- Scenario tools (pp.34 to 36) ----
async function listAids(env: Env, campaignId: string): Promise<Aid[]> {
  const { results } = await env.DB.prepare("SELECT id, kind, data FROM solo_aid WHERE campaign_id = ? ORDER BY created_at, rowid").bind(campaignId).all<{ id: string; kind: Aid["kind"]; data: string }>();
  return results.map((a) => ({ id: a.id, kind: a.kind, ...JSON.parse(a.data) }));
}
const setAid = (env: Env, id: string, data: Secret | Track) => env.DB.prepare("UPDATE solo_aid SET data = ? WHERE id = ?").bind(JSON.stringify(data), id);

async function addAid(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  let data: Secret | Track;
  if (body.kind === "secret") {
    const text = readText(body.text, "text", MAX_AID_CHARS);
    if (text instanceof Response) return text;
    data = { text, seq: adventure.seq, surfaced: false };
  } else if (body.kind === "track") {
    const name = readText(body.name, "name", MAX_NAME_CHARS);
    if (name instanceof Response) return name;
    const range = readRange(body.low, body.high);
    if (typeof range === "string") return error(400, range);
    // It starts at 0 where it has one, as the Trust Track does, and otherwise at its first step.
    data = { name, ...range, at: Math.min(Math.max(range.low, 0), range.high), notes: {} };
  } else return error(400, "kind must be secret or track");
  const id = crypto.randomUUID();
  const added = await env.DB.prepare("INSERT INTO solo_aid (id, campaign_id, kind, data, created_at) SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM solo_aid WHERE campaign_id = ?2) < ?6")
    .bind(id, adventure.id, body.kind, JSON.stringify(data), Date.now(), MAX_AIDS)
    .run();
  if (added.meta.changes === 0) return error(409, `There is room for ${MAX_AIDS} secrets and tracks. Remove some first`);
  return Response.json({ aid: { id, kind: body.kind, ...data } }, { status: 201 });
}

// A step moved is told in the story. New words are not.
async function changeAid(env: Env, adventure: Adventure, id: string, body: Record<string, unknown>): Promise<Response> {
  const found = (await listAids(env, adventure.id)).find((a) => a.id === id);
  if (!found) return error(404, "Not found");
  if (found.kind === "secret") {
    const { kind, id: _, ...secret } = found;
    if (secret.surfaced) return error(409, "This secret is already out");
    const text = readText(body.text, "text", MAX_AID_CHARS);
    if (text instanceof Response) return text;
    await setAid(env, id, { ...secret, text }).run();
    return Response.json({ aid: { id, kind, ...secret, text } });
  }
  const { kind, id: _, ...track } = found;
  const next = { ...track };
  if (body.notes !== undefined) {
    const notes = mergeNotes(track, body.notes);
    if (typeof notes === "string") return error(400, notes);
    next.notes = notes;
  }
  if (body.at !== undefined) {
    if (!Number.isInteger(body.at) || (body.at as number) < track.low || (body.at as number) > track.high) return error(400, `at must be a whole number from ${track.low} to ${track.high}`);
    next.at = body.at as number;
  }
  const aid = { id, kind, ...next };
  if (next.at === track.at) {
    await setAid(env, id, next).run();
    return Response.json({ aid });
  }
  const told = await record(env, adventure, "track", { name: track.name, from: track.at, to: next.at, note: next.notes[next.at] ?? "" }, { also: [setAid(env, id, next)] });
  return told.ok ? Response.json({ ...((await told.json()) as object), aid }, { status: 201 }) : told;
}

async function surfaceSecret(env: Env, adventure: Adventure, id: string): Promise<Response> {
  const found = (await listAids(env, adventure.id)).find((a) => a.id === id);
  if (found?.kind !== "secret") return error(404, "Not found");
  if (found.surfaced) return error(409, "This secret is already out");
  const { kind, id: _, ...secret } = found;
  const told = await record(env, adventure, "secret", { text: secret.text }, { also: [setAid(env, id, { ...secret, surfaced: true })] });
  return told.ok ? Response.json({ ...((await told.json()) as object), aid: { id, kind, ...secret, surfaced: true } }, { status: 201 }) : told;
}

async function removeAid(env: Env, adventure: Adventure, id: string): Promise<Response> {
  const gone = await env.DB.prepare("DELETE FROM solo_aid WHERE id = ? AND campaign_id = ?").bind(id, adventure.id).run();
  return gone.meta.changes > 0 ? Response.json({}) : error(404, "Not found");
}

// A table from a scenario or the core book: the dice are rolled here, and the player reads the row.
async function rollTable(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  const name = readText(body.name, "name", MAX_NAME_CHARS);
  if (name instanceof Response) return name;
  const die = String(body.die);
  if (!Object.hasOwn(TABLE_DICE, die)) return error(400, `die must be one of ${Object.keys(TABLE_DICE).join(", ")}`);
  const values = rollOrTyped(TABLE_DICE[die], body.typed);
  if (values instanceof Response) return values;
  return record(env, adventure, "table", { name, die, dice: values.map((value, i) => ({ size: TABLE_DICE[die][i], value })), total: tableTotal(die, values), typed: body.typed != null });
}

function readText(value: unknown, field: string, max: number): string | Response {
  const text = typeof value === "string" ? value.trim() : "";
  return text && text.length <= max ? text : error(400, `${field} must be 1 to ${max} characters`);
}

async function startScene(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  const stop = blocked(adventure);
  if (stop) return stop;
  const title = readText(body.title, "title", MAX_NAME_CHARS);
  if (title instanceof Response) return title;
  if (body.downtime !== true) return record(env, adventure, "scene", { title });
  const job = await currentJob(env, adventure.id);
  if (job?.taken && !job.finished) return error(409, "Downtime comes between jobs. Finish the job first");
  return record(env, adventure, "scene", { title, downtime: true });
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

// ---- Taking things out of the story, and putting them back (ADR 0013) ----
async function listRemovals(env: Env, campaignId: string): Promise<(Removal & { id: string })[]> {
  const { results } = await env.DB.prepare("SELECT id, data FROM solo_removed WHERE campaign_id = ? ORDER BY created_at, rowid").bind(campaignId).all<{ id: string; data: string }>();
  return results.map((r) => ({ id: r.id, ...(JSON.parse(r.data) as Removal) }));
}

// For the player's list, newest first: the first event of each, which names it, or the writing.
async function listRemoved(env: Env, campaignId: string) {
  const removals = (await listRemovals(env, campaignId)).reverse();
  if (!removals.length) return [];
  const { results } = await env.DB.prepare("SELECT id, MIN(seq) AS seq, kind, data, removed_by AS removedBy FROM solo_event WHERE campaign_id = ? AND removed_by IS NOT NULL GROUP BY removed_by").bind(campaignId).all<{ id: string; seq: number; kind: EventKind; data: string; removedBy: string }>();
  const first = new Map(results.map(({ removedBy, ...e }) => [removedBy, { ...e, data: JSON.parse(e.data) }]));
  return removals.map((r) => (first.has(r.id) ? { id: r.id, event: first.get(r.id) } : { id: r.id, note: r.notes[0].content }));
}

// Body: {id} of an event or {note} for the writing after that event number. look: only say what would happen.
async function removeEntry(env: Env, adventure: Adventure, body: Record<string, unknown>, look: boolean): Promise<Response> {
  if (typeof body.id !== "string" && !Number.isInteger(body.note)) return error(400, "id or note is required");
  if (body.putBack !== undefined && typeof body.putBack !== "boolean") return error(400, "putBack must be true or false");
  const { events, notes } = await readStory(env, adventure, -1, true);
  const story = { ...adventure, spendDue: adventure.spendDue === 1, events: events.map((e) => ({ removedBy: null, ...e })) as LoggedEvent[], notes: notes.map(({ afterSeq, content }) => ({ afterSeq, content })) };
  const plan = planRemoval(story, typeof body.id === "string" ? { id: body.id } : { note: body.note as number });
  if (!plan) return error(404, "This is no longer in the story");
  if (look) return Response.json({ says: plan.says, back: plan.back });
  const putBack = body.putBack === true;
  const id = crypto.randomUUID();
  const removal: Removal = { notes: plan.notes, back: putBack ? plan.back : {}, due: plan.due, open: plan.open };
  const now = levelsWithout(story, plan, putBack);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO solo_removed (id, campaign_id, data, created_at) VALUES (?, ?, ?, ?)").bind(id, adventure.id, JSON.stringify(removal), Date.now()),
    env.DB.prepare("UPDATE solo_event SET removed_by = ? WHERE campaign_id = ? AND id IN (SELECT value FROM json_each(?))").bind(id, adventure.id, JSON.stringify(plan.events.map((e) => e.id))),
    env.DB.prepare("DELETE FROM solo_note WHERE campaign_id = ? AND after_seq IN (SELECT value FROM json_each(?))").bind(adventure.id, JSON.stringify(plan.notes.map((n) => n.afterSeq))),
    setLevels(env, adventure, now, plan.open === null ? adventure.openEventId : null),
  ]);
  return Response.json({ id });
}

const setLevels = (env: Env, adventure: Adventure, now: { surveillance: number; survival: number; edge: number; spendDue: boolean }, openEventId: string | null) =>
  env.DB.prepare("UPDATE solo_adventure SET surveillance = ?, survival = ?, edge = ?, spend_due = ?, open_event_id = ? WHERE campaign_id = ?").bind(now.surveillance, now.survival, now.edge, Number(now.spendDue), openEventId, adventure.id);

async function putBackEntry(env: Env, adventure: Adventure, id: string): Promise<Response> {
  const removal = (await listRemovals(env, adventure.id)).find((r) => r.id === id);
  if (!removal) return error(404, "This is back in the story already");
  if (removal.open !== null && adventure.openEventId) return error(409, "Accept or push the last answer first. This one is waiting for the same");
  const open = removal.open === null ? null : await env.DB.prepare("SELECT id FROM solo_event WHERE campaign_id = ? AND seq = ?").bind(adventure.id, removal.open).first<{ id: string }>();
  const { kept, ...now } = levelsAgain({ ...adventure, spendDue: adventure.spendDue === 1 }, removal);
  const written = new Map((await readStory(env, adventure, 0)).notes.map((n) => [n.afterSeq, n.content]));
  const notes: Note[] = removal.notes.map((n) => ({ ...n, content: joinNotes(n.content, written.get(n.afterSeq)) }));
  await env.DB.batch([
    env.DB.prepare("UPDATE solo_event SET removed_by = NULL WHERE campaign_id = ? AND removed_by = ?").bind(adventure.id, id),
    env.DB.prepare(
      "INSERT INTO solo_note (campaign_id, after_seq, content, rev, updated_at) SELECT ?1, json_extract(value, '$.afterSeq'), json_extract(value, '$.content'), 1, ?3 FROM json_each(?2) WHERE true " +
        "ON CONFLICT (campaign_id, after_seq) DO UPDATE SET content = excluded.content, rev = rev + 1, updated_at = excluded.updated_at",
    ).bind(adventure.id, JSON.stringify(notes), Date.now()),
    env.DB.prepare("DELETE FROM solo_removed WHERE id = ?").bind(id),
    setLevels(env, adventure, now, open?.id ?? adventure.openEventId),
  ]);
  return Response.json({ kept });
}

// Attitude and location may be empty, and only the Cast has them.
function readDetail(body: Record<string, unknown>, field: "attitude" | "location"): string | null | Response {
  const value = body[field];
  if (value === undefined) return null;
  return typeof value === "string" && value.trim().length <= MAX_ITEM_CHARS ? value.trim() : error(400, `${field} must be at most ${MAX_ITEM_CHARS} characters`);
}

const insertItem = (env: Env, adventure: Adventure, id: string, list: Item["list"], text: string, attitude = "", location = "") =>
  env.DB.prepare("INSERT INTO solo_item (id, campaign_id, list, text, created_at, attitude, location) SELECT ?1, ?2, ?3, ?4, ?5, ?7, ?8 WHERE (SELECT COUNT(*) FROM solo_item WHERE campaign_id = ?2) < ?6").bind(id, adventure.id, list, text, Date.now(), MAX_ITEMS, attitude, location);

async function addItem(env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  if (body.list !== "thread" && body.list !== "cast") return error(400, "list must be thread or cast");
  const text = readText(body.text, "text", MAX_ITEM_CHARS);
  if (text instanceof Response) return text;
  const attitude = body.list === "cast" ? readDetail(body, "attitude") : null;
  if (attitude instanceof Response) return attitude;
  const location = body.list === "cast" ? readDetail(body, "location") : null;
  if (location instanceof Response) return location;
  const id = crypto.randomUUID();
  const added = await insertItem(env, adventure, id, body.list, text, attitude ?? "", location ?? "").run();
  if (added.meta.changes === 0) return error(409, `The lists hold ${MAX_ITEMS} lines. Remove some first`);
  return Response.json({ item: { id, list: body.list, text, attitude: attitude ?? "", location: location ?? "", done: false } }, { status: 201 });
}

async function changeItem(env: Env, adventure: Adventure, id: string, body: Record<string, unknown>): Promise<Response> {
  const text = body.text === undefined ? null : readText(body.text, "text", MAX_ITEM_CHARS);
  if (text instanceof Response) return text;
  const attitude = readDetail(body, "attitude");
  if (attitude instanceof Response) return attitude;
  const location = readDetail(body, "location");
  if (location instanceof Response) return location;
  if (body.done !== undefined && typeof body.done !== "boolean") return error(400, "done must be true or false");
  const row = await env.DB.prepare("UPDATE solo_item SET text = COALESCE(?1, text), done = COALESCE(?2, done), attitude = IIF(list = 'cast', COALESCE(?3, attitude), ''), location = IIF(list = 'cast', COALESCE(?4, location), '') WHERE id = ?5 AND campaign_id = ?6 RETURNING id, list, text, attitude, location, done")
    .bind(text, body.done === undefined ? null : Number(body.done), attitude, location, id, adventure.id)
    .first<{ id: string; list: string; text: string; attitude: string; location: string; done: number }>();
  return row ? Response.json({ item: { ...row, done: row.done === 1 } }) : error(404, "Not found");
}

async function removeItem(env: Env, adventure: Adventure, id: string): Promise<Response> {
  const gone = await env.DB.prepare("DELETE FROM solo_item WHERE id = ? AND campaign_id = ?").bind(id, adventure.id).run();
  return gone.meta.changes > 0 ? Response.json({}) : error(404, "Not found");
}

export async function handleSolo(request: Request, env: Env, pathname: string): Promise<Response> {
  const { method } = request;
  if (pathname === "/api/solo" && method === "POST") return createAdventure(request, env);
  if (pathname === "/api/solo/restore" && method === "POST") return restoreAdventure(request, env);
  if (pathname === "/api/solo/view" && method === "GET") return viewAdventure(request, env);
  const adventure = await identify(request, env);
  if (adventure instanceof Response) return adventure;
  if (pathname === "/api/solo" && method === "GET") return loadAdventure(request, env, adventure);
  if (pathname === "/api/solo/backup" && method === "GET") return backup(env, adventure);
  if (pathname === "/api/solo/markdown" && method === "GET") return markdown(env, adventure);
  if (pathname === "/api/solo/crew" && method === "POST") return addToCrew(request, env, adventure.id); // a sheet is larger than other bodies
  const [, part, id = "", verb = ""] = /^\/api\/solo\/([a-z]+)(?:\/([A-Za-z0-9-]+))?(?:\/([a-z]+))?$/.exec(pathname) ?? [];
  const key = `${method} ${part}${id && "/id"}${verb && "/" + verb}`;
  const body = await readBody(request, part === "notes" ? MAX_NOTE_CHARS : MAX_BODY_CHARS);
  if (body instanceof Response) return body;
  return key === "POST reroll" ? reroll(request, env, adventure, body) : act(request, env, adventure, { key, id, body });
}

// Takes the newest roll back, with all it changed, and makes the same request again. Body: {style?} to spend the Style again,
// {typed?} for the player's own dice.
async function reroll(request: Request, env: Env, adventure: Adventure, body: Record<string, unknown>): Promise<Response> {
  if (body.style !== undefined && typeof body.style !== "boolean") return error(400, "style must be true or false");
  const found = await findReroll(env, adventure);
  if (!found) return error(409, "Something came after this roll, so it stands");
  const sizes = body.style === true ? found.sizes : found.plainSizes;
  if (body.typed != null) {
    const typed = rollOrTyped(sizes, body.typed);
    if (typed instanceof Response) return typed;
  }
  const { typed: _, styled, ...asked } = found.ask.body;
  if (!(await takeBack(env, adventure, found))) return error(409, "The adventure changed in another tab");
  const before = (await env.DB.prepare(ADVENTURE + "campaign.id = ?").bind(adventure.id).first<Adventure>())!;
  const response = await act(request, env, before, { ...found.ask, body: { ...asked, ...(styled === true && body.style === true && { styled }), ...(body.typed != null && { typed: body.typed }) } });
  if (response.ok) return response;
  // Only if the crew or the sheet changed meanwhile. The page loads again on a 409.
  return error(409, `The roll was taken back, but not made again: ${((await response.json()) as { error: string }).error}`);
}

async function act(request: Request, env: Env, adventure: Adventure, asked: Ask): Promise<Response> {
  const { key, id, body: given } = asked;
  if (canRepeat(key)) adventure = { ...adventure, ask: asked };
  const handlers: Record<string, ((body: Record<string, unknown>) => Promise<Response>) | undefined> = {
    "POST queries": (body) => ask(env, adventure, body),
    "POST queries/id/push": (body) => pushQuery(env, adventure, id, body),
    "POST queries/id/accept": () => accept(env, adventure, id),
    "PUT name": (body) => rename(env, adventure, body),
    "PUT stop": (body) => setStopLine(env, adventure, body),
    "PUT share": (body) => setShared(request, env, adventure, body),
    "PUT meters": (body) => setMeters(env, adventure, body),
    "PUT edge": (body) => setEdge(env, adventure, body),
    "POST spends": (body) => spend(env, adventure, body),
    "POST crew/id/style": () => spendStyle(env, adventure, id),
    "DELETE crew/id": () => setRemoved(env, adventure.id, id, true),
    "POST crew/id/restore": () => setRemoved(env, adventure.id, id, false),
    "POST keywords": (body) => search(env, adventure, body),
    "POST keywords/id/again": () => searchAgain(env, adventure, id),
    "POST jobs": (body) => offerJob(env, adventure, body),
    ...Object.fromEntries((["target", "take", "decline", "surface", "finish", "debrief"] as const).map((v) => [`POST jobs/id/${v}`, (body: Record<string, unknown>) => changeJob(env, adventure, id, v, body)])),
    "POST doctrines": (body) => setDoctrine(env, adventure, body),
    "POST downtimes": (body) => downtimeEvent(env, adventure, body),
    "POST closes": (body) => closeScene(env, adventure, body),
    "POST aids": (body) => addAid(env, adventure, body),
    "PATCH aids/id": (body) => changeAid(env, adventure, id, body),
    "POST aids/id/surface": () => surfaceSecret(env, adventure, id),
    "DELETE aids/id": () => removeAid(env, adventure, id),
    "POST tables": (body) => rollTable(env, adventure, body),
    "POST scenes": (body) => startScene(env, adventure, body),
    "PUT notes": (body) => saveNote(env, adventure, body),
    "POST removing": (body) => removeEntry(env, adventure, body, true),
    "POST removals": (body) => removeEntry(env, adventure, body, false),
    "POST removals/id/restore": () => putBackEntry(env, adventure, id),
    "POST items": (body) => addItem(env, adventure, body),
    "PATCH items/id": (body) => changeItem(env, adventure, id, body),
    "DELETE items/id": () => removeItem(env, adventure, id),
  };
  return handlers[key]?.(given) ?? error(404, "Not found");
}
