// Rolls and the Campaign roll log (spec #20, ticket #25). index.ts has identified the caller;
// every query is scoped to that caller's Campaign. Responses never carry sheet data: only the
// roller's name, the label, the request and the result.
import { DIE_SIZES, MAX_HELPERS, MAX_STEPS, cryptoRandom, push, pushRefusal, roll, type Attribute, type DieSize, type Random, type RollRequest, type RollResult } from "./roll";

const MAX_BODY_CHARS = 4096;
const MAX_LABEL_CHARS = 100;
const LOG_LIMIT = 50;
const ATTRIBUTES: readonly Attribute[] = ["body", "flex", "tech", "cool"];

export type RollCaller =
  | { kind: "gm"; campaignId: string }
  | { kind: "join"; campaignId: string }
  | { kind: "edit"; campaignId: string; characterId: string };

// The random source. Production uses the platform's cryptographic one; tests swap in a fixed
// source here, so the HTTP interface is unchanged.
let source: Random = cryptoRandom;
export function setRandomSource(next: Random | null): void {
  source = next ?? cryptoRandom;
}

const error = (status: number, message: string) => Response.json({ error: message }, { status });

async function createRoll(request: Request, env: Env, caller: RollCaller): Promise<Response> {
  if (caller.kind === "join") return error(403, "This link cannot do that");
  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) return error(413, "Request too large");
  let body: { label?: unknown; dice?: unknown; modifier?: unknown; characterId?: unknown; attribute?: unknown; gear?: unknown; reliabilityDie?: unknown; accuracyDie?: unknown; datalinkDie?: unknown; helpers?: unknown; passive?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return error(400, "Body must be JSON");
  }
  if (typeof body !== "object" || body === null) return error(400, "Body must be JSON");
  const { label, dice, modifier, characterId, attribute, gear, reliabilityDie, accuracyDie, datalinkDie, helpers, passive } = body;
  if (typeof label !== "string" || label.length > MAX_LABEL_CHARS) return error(400, `label must be a string of up to ${MAX_LABEL_CHARS} characters`);
  if (!Array.isArray(dice) || dice.length > 2 || !dice.every((d) => DIE_SIZES.includes(d))) {
    return error(400, "dice must be up to two sizes from 6, 8, 10 and 12");
  }
  if (!Number.isInteger(modifier) || Math.abs(modifier as number) > MAX_STEPS) {
    return error(400, `modifier must be a whole number from -${MAX_STEPS} to ${MAX_STEPS}`);
  }
  for (const [name, value] of [["accuracyDie", accuracyDie], ["datalinkDie", datalinkDie]] as const) {
    if (value != null && !DIE_SIZES.includes(value as DieSize)) return error(400, `${name} must be one of 6, 8, 10 and 12`);
  }
  if (helpers != null && (!Array.isArray(helpers) || helpers.length > MAX_HELPERS || !helpers.every((d) => DIE_SIZES.includes(d)))) {
    return error(400, `helpers must be up to ${MAX_HELPERS} sizes from 6, 8, 10 and 12`);
  }
  if (passive != null && typeof passive !== "boolean") return error(400, "passive must be true or false");
  if (characterId != null && typeof characterId !== "string") return error(400, "characterId must be a string");
  if (attribute != null && !ATTRIBUTES.includes(attribute as Attribute)) return error(400, "attribute must be body, flex, tech or cool");
  if (gear != null && typeof gear !== "boolean") return error(400, "gear must be true or false");
  if (reliabilityDie != null && !DIE_SIZES.includes(reliabilityDie as DieSize)) return error(400, "reliabilityDie must be 6, 8, 10 or 12");

  let rollerId: string | null = null;
  let roller = "GM";
  if (caller.kind === "edit") {
    if (characterId != null && characterId !== caller.characterId) return error(403, "This link can only roll as its own character");
    rollerId = caller.characterId;
  } else if (characterId != null) {
    rollerId = characterId;
  }
  if (rollerId !== null) {
    const row = await env.DB.prepare("SELECT name FROM character WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL")
      .bind(rollerId, caller.campaignId)
      .first<{ name: string | null }>();
    if (!row) return error(404, "Not found");
    roller = row.name?.trim() || "(unnamed)";
  }

  const rollRequest: RollRequest = { dice: dice as DieSize[], modifier: modifier as number };
  if (accuracyDie != null) rollRequest.accuracyDie = accuracyDie as DieSize;
  if (datalinkDie != null) rollRequest.datalinkDie = datalinkDie as DieSize;
  if (Array.isArray(helpers) && helpers.length) rollRequest.helpers = helpers as DieSize[];
  if (passive === true) rollRequest.passive = true;
  if (attribute != null) rollRequest.attribute = attribute as Attribute;
  if (gear != null) rollRequest.gear = gear as boolean;
  if (reliabilityDie != null) rollRequest.reliabilityDie = reliabilityDie as DieSize;
  const result = roll(rollRequest, source);
  const id = crypto.randomUUID();
  const createdAt = Date.now();
  await env.DB.prepare(
    "INSERT INTO roll (id, campaign_id, character_id, roller, label, request, result, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(id, caller.campaignId, rollerId, roller, label, JSON.stringify(rollRequest), JSON.stringify(result), createdAt)
    .run();
  return Response.json({ id, roller, label, request: rollRequest, result, createdAt }, { status: 201 });
}

async function listRolls(env: Env, caller: RollCaller): Promise<Response> {
  const { results } = await env.DB.prepare(
    "SELECT id, roller, label, request, result, created_at AS createdAt FROM roll " +
      "WHERE campaign_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?",
  )
    .bind(caller.campaignId, LOG_LIMIT)
    .all<{ id: string; roller: string; label: string; request: string; result: string; createdAt: number }>();
  // A row that does not parse is skipped, so one bad row cannot break the log.
  const rolls = [];
  for (const r of results) {
    try {
      rolls.push({ ...r, request: JSON.parse(r.request), result: JSON.parse(r.result) });
    } catch {
      continue;
    }
  }
  return Response.json({ rolls });
}

// POST /api/rolls/:id/push: the roll's own Edit link or a GM link of the Campaign. The outcome is
// stored in result.push; the update only applies while the stored result is unchanged, so two
// racing pushes cannot both land.
export async function handlePush(request: Request, env: Env, caller: RollCaller, id: string): Promise<Response> {
  if (request.method !== "POST") return error(405, "Method not allowed");
  if (caller.kind === "join") return error(403, "This link cannot do that");
  const row = await env.DB.prepare(
    "SELECT id, character_id AS characterId, roller, label, request, result, created_at AS createdAt FROM roll WHERE id = ? AND campaign_id = ?",
  )
    .bind(id, caller.campaignId)
    .first<{ id: string; characterId: string | null; roller: string; label: string; request: string; result: string; createdAt: number }>();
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
  const pushed: RollResult = { ...result, push: push(rollRequest, result, source) };
  const update = await env.DB.prepare("UPDATE roll SET result = ? WHERE id = ? AND result = ?")
    .bind(JSON.stringify(pushed), row.id, row.result)
    .run();
  if (update.meta.changes === 0) return error(409, "This roll has already been pushed");
  return Response.json({ id: row.id, roller: row.roller, label: row.label, request: rollRequest, result: pushed, createdAt: row.createdAt });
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
  if (request.method === "GET") return listRolls(env, caller);
  if (request.method === "DELETE") return clearRolls(env, caller);
  return error(405, "Method not allowed");
}
