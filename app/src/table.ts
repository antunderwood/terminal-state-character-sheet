// The Referee's table: what a group's Referee watches and changes during play (ADR 0017). index.ts has checked that the
// caller holds the Referee link and passes in its Campaign. Nothing here is ever sent to a Join or Edit link.
import { STYLE, addAdvancement } from "./crew";
import { DOWNTIME_EVENTS, SUITS, drawEncounter, type Place } from "./encounters";
import { MAX_METER } from "./proxie";
import { MAX_STYLE_SPEND } from "./roll";
import { random, recentRolls, type RollCaller } from "./rolls";
import { DEBRIEF, earned } from "./triggers";

const MAX_BODY_CHARS = 32768;
const MAX_EDGE = 99;
const SHOWN_ROLLS = 20;

const error = (status: number, message: string) => Response.json({ error: message }, { status });

const max = (key: string) => `CAST(NULLIF(json_extract(sheet, '$.${key}'), '') AS INTEGER)`;
const condition = (key: string) => `(COALESCE(json_extract(sheet, '$.${key}c'), 0) = 1) AS ${key}`;

// One row for each live character, oldest first: the Roster's summary columns, and what changes during play, read from
// the sheets by the database so that no sheet is parsed here.
export async function listCharacters(env: Env, campaignId: string) {
  const { results } = await env.DB.prepare(
    "SELECT id, name, concept, profession, humanity_type AS humanityType, social_status AS socialStatus, health, resolve, firewall, rep, cred, updated_at AS updatedAt, " +
      `${max("hp")} AS healthMax, ${max("rs")} AS resolveMax, ${max("fw")} AS firewallMax, ${STYLE} AS style, ${["body", "flex", "tech", "cool"].map(condition).join(", ")} ` +
      "FROM character WHERE campaign_id = ? AND deleted_at IS NULL ORDER BY created_at, id",
  )
    .bind(campaignId)
    .all<{ id: string; name: string | null } & Record<"body" | "flex" | "tech" | "cool", number>>();
  return results.map(({ body, flex, tech, cool, ...row }) => ({ ...row, conditions: Object.entries({ body, flex, tech, cool }).flatMap(([attribute, on]) => (on ? [attribute] : [])) }));
}

type State = { edge: number; sessionAt: number | null; debriefedAt: number | null; metersOn: number; surveillance: number; survival: number; card: string | null };
const STATE = "table_edge AS edge, session_at AS sessionAt, debriefed_at AS debriefedAt, meters_on AS metersOn, table_surveillance AS surveillance, table_survival AS survival, table_card AS card";
const shown = ({ metersOn, surveillance, survival, card, ...rest }: State) => ({ ...rest, card: card && JSON.parse(card), meters: metersOn ? { surveillance, survival } : null });

async function show(env: Env, campaignId: string): Promise<Response> {
  const state = (await env.DB.prepare(`SELECT ${STATE} FROM campaign WHERE id = ?`).bind(campaignId).first<State>())!;
  const [characters, rolls] = await Promise.all([listCharacters(env, campaignId), recentRolls(env, campaignId, SHOWN_ROLLS, true, state.sessionAt ?? 0)]);
  return Response.json({ ...shown(state), characters, rolls });
}

// Body: {meters: true or false} to use the Game Meters or not, or whole numbers to add to edge, surveillance and survival.
// Changes, not totals, so that Style spent at the same moment is not lost.
async function change(env: Env, campaignId: string, body: Record<string, unknown>): Promise<Response> {
  const { meters, edge = 0, surveillance = 0, survival = 0 } = body;
  if (meters !== undefined && typeof meters !== "boolean") return error(400, "meters must be true or false");
  if (![edge, surveillance, survival].every((n) => Number.isInteger(n) && Math.abs(n as number) <= MAX_EDGE)) return error(400, "edge, surveillance and survival must be whole numbers to add");
  const state = await env.DB.prepare(
    "UPDATE campaign SET table_edge = MIN(?1, MAX(0, table_edge + ?2)), table_surveillance = MIN(?3, MAX(0, table_surveillance + ?4)), table_survival = MIN(?3, MAX(0, table_survival + ?5)), " +
      `meters_on = COALESCE(?6, meters_on) WHERE id = ?7 RETURNING ${STATE}`,
  )
    .bind(MAX_EDGE, edge, MAX_METER, surveillance, survival, meters === undefined ? null : Number(meters), campaignId)
    .first<State>();
  return Response.json(shown(state!));
}

// Edge does not carry over to the next session (core p.257). The page resets the sheets (ADR 0016).
async function startSession(env: Env, campaignId: string): Promise<Response> {
  const state = await env.DB.prepare(`UPDATE campaign SET table_edge = 0, session_at = ?, table_card = NULL, table_met = '[]' WHERE id = ? RETURNING ${STATE}`).bind(Date.now(), campaignId).first<State>();
  return Response.json(shown(state!));
}

// Body: {place, free}. A random card (core pp.257 and 268) costs 1 Edge, unless it is the Referee's own to give, as about one a
// shift is. What the card adds to the Game Meters happens at once, if they are in use.
async function encounter(env: Env, campaignId: string, body: Record<string, unknown>): Promise<Response> {
  const { place, free = false } = body;
  if (!Object.hasOwn(SUITS, String(place))) return error(400, `place must be one of ${Object.keys(SUITS).join(", ")}`);
  if (typeof free !== "boolean") return error(400, "free must be true or false");
  const row = (await env.DB.prepare("SELECT table_met AS met, (SELECT COUNT(*) FROM character WHERE campaign_id = campaign.id AND deleted_at IS NULL) AS crew FROM campaign WHERE id = ?").bind(campaignId).first<{ met: string; crew: number }>())!;
  const met = JSON.parse(row.met) as string[];
  const { card, name, text, about, surveillance, survival } = drawEncounter(place as Place, met, Math.max(1, row.crew), random);
  const state = await env.DB.prepare(
    "UPDATE campaign SET table_edge = table_edge - ?1, table_card = ?2, table_met = ?3, table_surveillance = IIF(meters_on, MIN(?4, MAX(0, table_surveillance + ?5)), table_surveillance), " +
      `table_survival = IIF(meters_on, MIN(?4, MAX(0, table_survival + ?6)), table_survival) WHERE id = ?7 AND table_edge >= ?1 RETURNING ${STATE}`,
  )
    .bind(free ? 0 : 1, JSON.stringify({ kind: "encounter", card, name, text, about, surveillance, survival }), JSON.stringify([...met, card]), MAX_METER, surveillance, survival, campaignId)
    .first<State>();
  return state ? Response.json(shown(state)) : error(409, "You have no Edge to spend");
}

const showCard = async (env: Env, campaignId: string, card: object | null): Promise<Response> =>
  Response.json(shown((await env.DB.prepare(`UPDATE campaign SET table_card = ? WHERE id = ? RETURNING ${STATE}`).bind(card && JSON.stringify(card), campaignId).first<State>())!));

// D10 on the core book's table (T.14.2.1, p.257). Colour only: it changes no numbers.
function downtime(env: Env, campaignId: string): Promise<Response> {
  const roll = 1 + Math.floor(random() * DOWNTIME_EVENTS.length);
  return showCard(env, campaignId, { kind: "downtime", roll, ...DOWNTIME_EVENTS[roll - 1] });
}

// The end of a session (core p.274). Body: {members: [{id, ap: [rows], rep: [rows]}], last}, the questions each character can
// answer yes to, and the debriefedAt the page last saw. The AP and Rep go on the sheets, and Edge is lost with the session.
async function debrief(env: Env, campaignId: string, body: Record<string, unknown>): Promise<Response> {
  const characters = await listCharacters(env, campaignId);
  const answers = Array.isArray(body.members) ? (body.members as ({ id?: unknown; ap?: unknown; rep?: unknown } | null)[]) : [];
  const members = [];
  for (const answer of answers) {
    const character = characters.find((c) => c.id === answer?.id);
    const sums = earned(answer);
    if (!character || !sums) return error(400, "members must list the questions answered yes, for characters in the Campaign");
    members.push({ id: character.id, name: character.name, ...sums });
  }
  if (!members.length || new Set(members.map((m) => m.id)).size < members.length) return error(400, "members must hold each character once");
  const last = body.last ?? null;
  if (last !== null && !Number.isInteger(last)) return error(400, "last must be a time or null");
  const state = await env.DB.prepare(`UPDATE campaign SET debriefed_at = ?1, table_edge = 0 WHERE id = ?2 AND debriefed_at IS ?3 RETURNING ${STATE}`).bind(Date.now(), campaignId, last).first<State>();
  if (!state) return error(409, "The debrief was already done on another page");
  try {
    await env.DB.batch(members.flatMap((m) => addAdvancement(env, m.id, m.ap, m.rep)));
  } catch (e) {
    await env.DB.prepare("UPDATE campaign SET debriefed_at = ? WHERE id = ?").bind(last, campaignId).run(); // nothing was given, so it can be sent again
    throw e;
  }
  return Response.json({ ...shown(state), members });
}

export const isTablePath = (pathname: string) => pathname === "/api/table" || pathname.startsWith("/api/table/");

export async function handleTable(request: Request, env: Env, campaignId: string, pathname: string): Promise<Response> {
  const route = `${request.method} ${pathname}`;
  if (route === "GET /api/table") return show(env, campaignId);
  if (route === "GET /api/table/debrief") return Response.json(DEBRIEF);
  if (route === "POST /api/table/session") return startSession(env, campaignId);
  if (route === "POST /api/table/downtime") return downtime(env, campaignId);
  if (route === "DELETE /api/table/card") return showCard(env, campaignId, null);
  const action = { "POST /api/table/encounter": encounter, "PATCH /api/table": change, "POST /api/table/debrief": debrief }[route];
  if (!action) return error(404, "Not found");
  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) return error(413, "Request too large");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return error(400, "Body must be JSON");
  }
  if (typeof body !== "object" || body === null) return error(400, "Body must be a JSON object");
  return action(env, campaignId, body as Record<string, unknown>);
}

// POST /api/style: a character's Style spent on what the app does not roll, such as a talent. As with a roll, the page takes it
// off the sheet (ADR 0016). Body: {style, characterId}, the second for a Referee with a sheet open. The answer says nothing of Edge.
export async function spendStyle(request: Request, env: Env, caller: RollCaller): Promise<Response> {
  if (caller.kind === "join" || (caller.kind === "edit" && caller.meters)) return error(403, "This link cannot do that");
  const body = (await request.json().catch(() => null)) as { style?: unknown; characterId?: unknown } | null;
  const style = body?.style;
  if (!Number.isInteger(style) || (style as number) < 1 || (style as number) > MAX_STYLE_SPEND) return error(400, `style must be a whole number from 1 to ${MAX_STYLE_SPEND}`);
  if (caller.kind === "gm" && !(await listCharacters(env, caller.campaignId)).some((c) => c.id === body?.characterId)) return error(404, "Not found");
  await addEdge(env, caller.campaignId, style as number).run();
  return new Response(null, { status: 204 });
}

// Takes Edge for what the Referee buys. False, and nothing taken, without enough.
export const takeEdge = async (env: Env, campaignId: string, cost: number): Promise<boolean> =>
  (await env.DB.prepare("UPDATE campaign SET table_edge = table_edge - ?1 WHERE id = ?2 AND table_edge >= ?1").bind(cost, campaignId).run()).meta.changes > 0;

// The statement that gives the Referee Edge equal to the Style a player spent (core p.257), run with the roll's own.
export const addEdge = (env: Env, campaignId: string, style: number) =>
  env.DB.prepare("UPDATE campaign SET table_edge = MIN(?, table_edge + ?) WHERE id = ?").bind(MAX_EDGE, style, campaignId);
