// Rolls and the Campaign roll log (spec #20, ticket #25). index.ts has identified the caller;
// every query is scoped to that caller's Campaign. Responses never carry sheet data: only the
// roller's name, the label, the request and the result.
import { DIE_SIZES, MAX_HELPERS, cryptoRandom, roll, type DieSize, type Random, type RollRequest } from "./roll";

const MAX_BODY_CHARS = 4096;
const MAX_LABEL_CHARS = 100;
const MAX_STEPS = 6;
const LOG_LIMIT = 50;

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
  let body: { label?: unknown; dice?: unknown; modifier?: unknown; characterId?: unknown; accuracyDie?: unknown; datalinkDie?: unknown; helpers?: unknown; passive?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return error(400, "Body must be JSON");
  }
  if (typeof body !== "object" || body === null) return error(400, "Body must be JSON");
  const { label, dice, modifier, characterId, accuracyDie, datalinkDie, helpers, passive } = body;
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
  return Response.json({
    rolls: results.map((r) => ({ ...r, request: JSON.parse(r.request), result: JSON.parse(r.result) })),
  });
}

export async function handleRolls(request: Request, env: Env, caller: RollCaller): Promise<Response> {
  if (request.method === "POST") return createRoll(request, env, caller);
  if (request.method === "GET") return listRolls(env, caller);
  return error(405, "Method not allowed");
}
