// Rolls and the Campaign roll log (spec #20, ticket #25). index.ts has identified the caller;
// every query is scoped to that caller's Campaign. Responses never carry sheet data: only the
// roller's name, the label, the request and the result.
import { ATTACKS, CHECKS, DIE_SIZES, MAX_FIREWALL, MAX_HELPERS, MAX_STEPS, MAX_STYLE_SPEND, NPC_REROLL, cryptoRandom, pressureOn, push, pushRefusal, roll, rollCheck, type Attack, type Attribute, type Check, type DieSize, type Random, type RollRequest, type RollResult } from "./roll";
import { addEdge, takeEdge } from "./table";
import { UNLUCKY, UNLUCKY_DICE, testPointsOn } from "./test-points";

const MAX_BODY_CHARS = 4096;
const MAX_LABEL_CHARS = 100;
const LOG_LIMIT = 50;
const ATTRIBUTES: readonly Attribute[] = ["body", "flex", "tech", "cool"];

export type RollCaller =
  | { kind: "gm"; campaignId: string }
  | { kind: "join"; campaignId: string }
  | { kind: "edit"; campaignId: string; characterId: string; meters?: { surveillance: number; survival: number } }; // meters: a solo adventure's, which weigh on its rolls

// The random source. Production uses the platform's cryptographic one; tests swap in a fixed
// source here, so the HTTP interface is unchanged.
let source: Random = cryptoRandom;
export function setRandomSource(next: Random | null): void {
  source = next ?? cryptoRandom;
}
export const random: Random = () => source();

const error = (status: number, message: string) => Response.json({ error: message }, { status });

async function createRoll(request: Request, env: Env, caller: RollCaller): Promise<Response> {
  if (caller.kind === "join") return error(403, "This link cannot do that");
  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) return error(413, "Request too large");
  let body: { label?: unknown; dice?: unknown; modifier?: unknown; characterId?: unknown; attribute?: unknown; gear?: unknown; reliabilityDie?: unknown; accuracyDie?: unknown; datalinkDie?: unknown; helpers?: unknown; passive?: unknown; fabricantLowSkill?: unknown; attack?: unknown; ammoDie?: unknown; styleSpent?: unknown; check?: unknown; pushes?: unknown; pride?: unknown; hidden?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return error(400, "Body must be JSON");
  }
  if (typeof body !== "object" || body === null) return error(400, "Body must be JSON");
  const { label, dice, modifier, characterId, attribute, gear, reliabilityDie, accuracyDie, datalinkDie, helpers, passive, fabricantLowSkill, attack, ammoDie, styleSpent, check, pushes, pride, hidden } = body;
  if (typeof label !== "string" || label.length > MAX_LABEL_CHARS) return error(400, `label must be a string of up to ${MAX_LABEL_CHARS} characters`);
  if (check != null && !CHECKS.includes(check as Check)) return error(400, `check must be one of ${CHECKS.join(", ")}`);
  if (check != null) {
    // Armor, ammo and credit are always two of one die; Firewall is one D6 per point.
    const sizes: unknown[] = Array.isArray(dice) ? dice : [];
    const same = DIE_SIZES.includes(sizes[0] as DieSize) && sizes.every((d) => d === sizes[0]);
    const ok = check === "firewall" ? same && sizes[0] === 6 && sizes.length <= MAX_FIREWALL : same && sizes.length === 2;
    if (!ok) return error(400, check === "firewall" ? `dice must be 1 to ${MAX_FIREWALL} D6` : "dice must be two of the same size");
  } else if (!Array.isArray(dice) || dice.length > 2 || !dice.every((d) => DIE_SIZES.includes(d))) {
    return error(400, "dice must be up to two sizes from 6, 8, 10 and 12");
  }
  if (!Number.isInteger(modifier) || Math.abs(modifier as number) > MAX_STEPS) {
    return error(400, `modifier must be a whole number from -${MAX_STEPS} to ${MAX_STEPS}`);
  }
  for (const [name, value] of [["accuracyDie", accuracyDie], ["datalinkDie", datalinkDie], ["ammoDie", ammoDie]] as const) {
    if (value != null && !DIE_SIZES.includes(value as DieSize)) return error(400, `${name} must be one of 6, 8, 10 and 12`);
  }
  if (helpers != null && (!Array.isArray(helpers) || helpers.length > MAX_HELPERS || !helpers.every((d) => DIE_SIZES.includes(d)))) {
    return error(400, `helpers must be up to ${MAX_HELPERS} sizes from 6, 8, 10 and 12`);
  }
  if (attack != null && !ATTACKS.includes(attack as Attack)) return error(400, `attack must be one of ${ATTACKS.join(", ")}`);
  if (attack === "follow" && ammoDie == null) return error(400, "A full-auto follow-up needs ammoDie");
  if (styleSpent != null && (!Number.isInteger(styleSpent) || (styleSpent as number) < 0 || (styleSpent as number) > MAX_STYLE_SPEND)) {
    return error(400, `styleSpent must be a whole number from 0 to ${MAX_STYLE_SPEND}`);
  }
  if (passive != null && typeof passive !== "boolean") return error(400, "passive must be true or false");
  if (fabricantLowSkill != null && typeof fabricantLowSkill !== "boolean") return error(400, "fabricantLowSkill must be true or false");
  if (characterId != null && typeof characterId !== "string") return error(400, "characterId must be a string");
  if (attribute != null && !ATTRIBUTES.includes(attribute as Attribute)) return error(400, "attribute must be body, flex, tech or cool");
  if (pushes != null && pushes !== 2) return error(400, "pushes must be 2");
  if (pride != null && typeof pride !== "boolean") return error(400, "pride must be true or false");
  if (pride && styleSpent) return error(400, "Style and Pride cannot be used on the same roll");
  if (hidden != null && typeof hidden !== "boolean") return error(400, "hidden must be true or false");
  if (hidden && (caller.kind !== "gm" || characterId != null)) return error(400, "Only the Referee's own roll can be hidden");
  if (gear != null && typeof gear !== "boolean") return error(400, "gear must be true or false");
  if (reliabilityDie != null && !DIE_SIZES.includes(reliabilityDie as DieSize)) return error(400, "reliabilityDie must be 6, 8, 10 or 12");

  let rollerId: string | null = null;
  let meters = caller.kind === "edit" ? caller.meters : undefined;
  let roller = "Referee";
  if (caller.kind === "edit") {
    if (characterId != null && characterId !== caller.characterId) return error(403, "This link can only roll as its own character");
    rollerId = caller.characterId;
  } else if (characterId != null) {
    rollerId = characterId;
  }
  if (rollerId !== null) {
    const row = await env.DB.prepare("SELECT character.name AS name, meters_on AS metersOn, table_surveillance AS surveillance, table_survival AS survival FROM character JOIN campaign ON campaign.id = campaign_id WHERE character.id = ? AND campaign_id = ? AND character.deleted_at IS NULL")
      .bind(rollerId, caller.campaignId)
      .first<{ name: string | null; metersOn: number; surveillance: number; survival: number }>();
    if (!row) return error(404, "Not found");
    if (row.metersOn) meters = row; // a group whose Referee uses them (core p.258)
    roller = row.name?.trim() || "(unnamed)";
  }

  const addExtras = (rollRequest: RollRequest) => {
    if (accuracyDie != null) rollRequest.accuracyDie = accuracyDie as DieSize;
    if (datalinkDie != null) rollRequest.datalinkDie = datalinkDie as DieSize;
    if (Array.isArray(helpers) && helpers.length) rollRequest.helpers = helpers as DieSize[];
    if (passive === true) rollRequest.passive = true;
    if (fabricantLowSkill === true) rollRequest.fabricantLowSkill = true;
    if (attribute != null) rollRequest.attribute = attribute as Attribute;
    const pressure = attribute != null && meters && pressureOn(attribute as Attribute, meters);
    if (pressure) rollRequest.pressure = pressure;
    if (attack != null) rollRequest.attack = attack as Attack;
    if (ammoDie != null) rollRequest.ammoDie = ammoDie as DieSize;
    if (styleSpent) rollRequest.styleSpent = styleSpent as number;
    if (pushes === 2) rollRequest.pushes = 2;
    if (pride === true) rollRequest.pride = true;
    if (gear != null) rollRequest.gear = gear as boolean;
    if (reliabilityDie != null) rollRequest.reliabilityDie = reliabilityDie as DieSize;
  };
  // A check has no Steps or extra dice, so only its dice are kept.
  const rollRequest: RollRequest = { dice: dice as DieSize[], modifier: check != null ? 0 : (modifier as number) };
  if (check != null) rollRequest.check = check as Check;
  else addExtras(rollRequest);
  const from = testPointsOn(env) && roller === UNLUCKY && !pride ? UNLUCKY_DICE : source;
  const result = rollRequest.check ? rollCheck(rollRequest.check, rollRequest.dice, source) : roll(rollRequest, from);
  const id = crypto.randomUUID();
  const createdAt = Date.now();
  const insert = env.DB.prepare(
    "INSERT INTO roll (id, campaign_id, character_id, roller, label, request, result, created_at, hidden) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(id, caller.campaignId, rollerId, roller, label, JSON.stringify(rollRequest), JSON.stringify(result), createdAt, Number(hidden === true));
  // A solo adventure's Edge is the system's, which tellRoll adds to. The Referee's own rolls earn none: NPCs have no Style (core p.257).
  const solo = caller.kind === "edit" && caller.meters;
  await env.DB.batch([insert, ...(rollRequest.styleSpent && rollerId !== null && !solo ? [addEdge(env, caller.campaignId, rollRequest.styleSpent)] : [])]);
  return Response.json({ id, roller, label, request: rollRequest, result, createdAt, npc: rollerId === null, hidden: hidden === true }, { status: 201 });
}

// Newest first, from a time on. Only a Referee is told of hidden rolls, and which rolls are hidden. npc: made with no character.
export async function recentRolls(env: Env, campaignId: string, limit: number, forReferee: boolean, since = 0) {
  const { results } = await env.DB.prepare(
    "SELECT id, roller, label, request, result, created_at AS createdAt, character_id IS NULL AS npc, hidden FROM roll " +
      `WHERE campaign_id = ? AND created_at >= ? ${forReferee ? "" : "AND hidden = 0 "}` +
      "ORDER BY created_at DESC, rowid DESC LIMIT ?",
  )
    .bind(campaignId, since, limit)
    .all<{ id: string; roller: string; label: string; request: string; result: string; createdAt: number; npc: number; hidden: number }>();
  // A row that does not parse is skipped, so one bad row cannot break the log.
  const rolls = [];
  for (const r of results) {
    try {
      rolls.push({ ...r, npc: r.npc === 1, hidden: r.hidden === 1, request: JSON.parse(r.request), result: JSON.parse(r.result) });
    } catch {
      continue;
    }
  }
  return rolls;
}

// POST /api/rolls/:id/push: the roll's own Edit link or a GM link of the Campaign. The outcome is
// stored in result.push; the update only applies while the stored result is unchanged, so two
// racing pushes cannot both land.
export async function handlePush(request: Request, env: Env, caller: RollCaller, id: string): Promise<Response> {
  if (request.method !== "POST") return error(405, "Method not allowed");
  if (caller.kind === "join") return error(403, "This link cannot do that");
  const row = await env.DB.prepare(
    "SELECT id, character_id AS characterId, roller, label, request, result, created_at AS createdAt, hidden FROM roll WHERE id = ? AND campaign_id = ?",
  )
    .bind(id, caller.campaignId)
    .first<{ id: string; characterId: string | null; roller: string; label: string; request: string; result: string; createdAt: number; hidden: number }>();
  if (!row) return error(404, "Not found");
  if (caller.kind === "edit" && row.characterId !== caller.characterId) return error(403, "This link can only push its own character's rolls");
  if (row.characterId !== null) {
    const alive = await env.DB.prepare("SELECT 1 AS ok FROM character WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL")
      .bind(row.characterId, caller.campaignId)
      .first();
    if (!alive) return error(404, "Not found");
  }
  let rollRequest: RollRequest;
  let result: RollResult;
  try {
    rollRequest = JSON.parse(row.request) as RollRequest;
    result = JSON.parse(row.result) as RollResult;
  } catch {
    return error(409, "This roll cannot be pushed");
  }
  const refusal = pushRefusal(rollRequest, result);
  if (refusal) return error(409, refusal);
  // The Referee pushes for an NPC only by spending Edge (core pp.227 and 257).
  const npc = row.characterId === null;
  if (npc && !(await takeEdge(env, caller.campaignId, NPC_REROLL))) return error(409, `Rolling again for an NPC costs ${NPC_REROLL} Edge, and you have less`);
  const pushed: RollResult = { ...result, ...(result.push && { firstPush: result.push }), push: push(rollRequest, result, source) };
  const update = await env.DB.prepare("UPDATE roll SET result = ? WHERE id = ? AND result = ?")
    .bind(JSON.stringify(pushed), row.id, row.result)
    .run();
  if (update.meta.changes === 0) {
    if (npc) await addEdge(env, caller.campaignId, NPC_REROLL).run();
    return error(409, "This roll has already been pushed");
  }
  return Response.json({ id: row.id, roller: row.roller, label: row.label, request: rollRequest, result: pushed, createdAt: row.createdAt, npc, hidden: row.hidden === 1 });
}

// POST /api/rolls/:id/show, GM only: a hidden roll appears in the players' Roll log. It cannot be hidden again.
export async function handleShow(env: Env, caller: RollCaller, id: string): Promise<Response> {
  if (caller.kind !== "gm") return error(403, "This link cannot do that");
  const { meta } = await env.DB.prepare("UPDATE roll SET hidden = 0 WHERE id = ? AND campaign_id = ?").bind(id, caller.campaignId).run();
  return meta.changes ? new Response(null, { status: 204 }) : error(404, "Not found");
}

// Solo only (ADR 0014): the same roll made again, as if the first had not been. A pushed roll has only its last push made
// again. Nothing is written until the caller runs save, together with the story's own change.
export async function rollAgain(env: Env, caller: { campaignId: string; characterId: string }, id: string, keepStyle: boolean) {
  const row = await env.DB.prepare("SELECT roller, label, request, result, created_at AS createdAt FROM roll WHERE id = ? AND campaign_id = ? AND character_id = ?")
    .bind(id, caller.campaignId, caller.characterId)
    .first<{ roller: string; label: string; request: string; result: string; createdAt: number }>();
  if (!row) return error(404, "Not found");
  const { styleSpent, ...rest } = JSON.parse(row.request) as RollRequest;
  const rollRequest: RollRequest = { ...rest, ...(styleSpent && keepStyle && { styleSpent }) };
  const { push: last, firstPush, ...first } = JSON.parse(row.result) as RollResult;
  const before: RollResult = { ...first, ...(firstPush && { push: firstPush }) };
  const result: RollResult = last
    ? { ...before, ...(firstPush && { firstPush }), push: push(rollRequest, before, source) }
    : rollRequest.check ? rollCheck(rollRequest.check, rollRequest.dice, source) : roll(rollRequest, source);
  return {
    entry: { id, roller: row.roller, label: row.label, request: rollRequest, result, createdAt: row.createdAt },
    save: env.DB.prepare("UPDATE roll SET request = ?, result = ? WHERE id = ?").bind(JSON.stringify(rollRequest), JSON.stringify(result), id),
  };
}

// GM only. Removes every roll of the caller's Campaign.
async function clearRolls(env: Env, caller: RollCaller): Promise<Response> {
  if (caller.kind !== "gm") return error(403, "This link cannot do that");
  await env.DB.prepare("DELETE FROM roll WHERE campaign_id = ?").bind(caller.campaignId).run();
  return new Response(null, { status: 204 });
}

// Run daily by the scheduled handler: removes rolls older than the retention window.
// Rolls reference characters without a foreign key, so purging characters leaves nothing behind.
export async function purgeRolls(env: Env, now: number, retentionMs: number): Promise<void> {
  await env.DB.prepare("DELETE FROM roll WHERE created_at < ?").bind(now - retentionMs).run();
}

export async function handleRolls(request: Request, env: Env, caller: RollCaller): Promise<Response> {
  if (request.method === "POST") return createRoll(request, env, caller);
  if (request.method === "GET") return Response.json({ rolls: await recentRolls(env, caller.campaignId, LOG_LIMIT, caller.kind === "gm") });
  if (request.method === "DELETE") return clearRolls(env, caller);
  return error(405, "Method not allowed");
}
