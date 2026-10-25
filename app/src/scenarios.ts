// GM-only Scenario endpoints (ticket 8). index.ts has already checked that the
// caller holds a GM token and passes in that token's Campaign; every query here
// is scoped by it, so a Scenario of another Campaign answers 404 like a missing id.

const MAX_BODY_CHARS = 100_000;
const MAX_NAME_CHARS = 100;
const MAX_NOTES_CHARS = 20_000;
const MAX_PARTICIPANTS = 200;

import { handleSnapshots, isSnapshotPath } from "./snapshots";

type Status = "not_started" | "running" | "ended";
type Scenario = { id: string; name: string; notes: string; status: Status; participants: string[]; createdAt: number };

const error = (status: number, message: string) => Response.json({ error: message }, { status });

const SELECT = "SELECT id, name, notes, status, created_at AS createdAt FROM scenario";
const LIVE = "deleted_at IS NULL";

async function withParticipants(env: Env, campaignId: string, rows: Omit<Scenario, "participants">[]): Promise<Scenario[]> {
  const { results } = await env.DB.prepare(
    "SELECT scenario_id AS scenarioId, character_id AS characterId FROM scenario_participant " +
      "WHERE campaign_id = ? AND character_id IN (SELECT id FROM character WHERE deleted_at IS NULL) ORDER BY rowid",
  )
    .bind(campaignId)
    .all<{ scenarioId: string; characterId: string }>();
  return rows.map((row) => ({
    ...row,
    participants: results.filter((p) => p.scenarioId === row.id).map((p) => p.characterId),
  }));
}

async function readBody(request: Request): Promise<Record<string, unknown> | Response> {
  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) return error(413, "Request too large");
  try {
    const body = JSON.parse(text);
    if (typeof body === "object" && body !== null && !Array.isArray(body)) return body;
  } catch {
    // falls through to the 400 below
  }
  return error(400, "Body must be a JSON object");
}

// Validates the fields present in a body. Absent fields stay undefined.
function parseFields(body: Record<string, unknown>): { name?: string; notes?: string } | Response {
  const out: { name?: string; notes?: string } = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > MAX_NAME_CHARS) {
      return error(400, `name must be 1 to ${MAX_NAME_CHARS} characters`);
    }
    out.name = body.name.trim();
  }
  if (body.notes !== undefined) {
    if (typeof body.notes !== "string" || body.notes.length > MAX_NOTES_CHARS) {
      return error(400, `notes must be text of at most ${MAX_NOTES_CHARS} characters`);
    }
    out.notes = body.notes;
  }
  return out;
}

async function list(env: Env, campaignId: string): Promise<Response> {
  const { results } = await env.DB.prepare(`${SELECT} WHERE campaign_id = ? AND ${LIVE} ORDER BY created_at, rowid`)
    .bind(campaignId)
    .all<Omit<Scenario, "participants">>();
  return Response.json({ scenarios: await withParticipants(env, campaignId, results) });
}

// Participants are character ids of this Campaign. Undefined when absent; a Response (400) when
// not a list of known ids of this Campaign. Repeats are dropped.
async function parseParticipants(env: Env, campaignId: string, value: unknown): Promise<string[] | undefined | Response> {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > MAX_PARTICIPANTS || value.some((v) => typeof v !== "string")) {
    return error(400, "participants must be a list of character ids");
  }
  const { results } = await env.DB.prepare("SELECT id FROM character WHERE campaign_id = ? AND deleted_at IS NULL")
    .bind(campaignId)
    .all<{ id: string }>();
  const known = new Set(results.map((r) => r.id));
  const ids = [...new Set(value as string[])];
  if (ids.some((id) => !known.has(id))) return error(400, "participants must be characters of this Campaign");
  return ids;
}

const insertParticipants = (env: Env, campaignId: string, scenarioId: string, ids: string[]) =>
  ids.map((characterId) =>
    // Guarded by the status, so a start that lands between update()'s check and this batch wins.
    env.DB.prepare(
      "INSERT INTO scenario_participant (scenario_id, campaign_id, character_id) SELECT ?, ?, ? " +
        "WHERE EXISTS (SELECT 1 FROM scenario WHERE id = ? AND campaign_id = ? AND status = 'not_started' AND deleted_at IS NULL)",
    ).bind(scenarioId, campaignId, characterId, scenarioId, campaignId),
  );

async function parseWrite(request: Request, env: Env, campaignId: string) {
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const fields = parseFields(body);
  if (fields instanceof Response) return fields;
  const participants = await parseParticipants(env, campaignId, body.participants);
  if (participants instanceof Response) return participants;
  return { ...fields, participants };
}

async function read(env: Env, campaignId: string, id: string): Promise<Scenario | null> {
  const row = await env.DB.prepare(`${SELECT} WHERE id = ? AND campaign_id = ? AND ${LIVE}`)
    .bind(id, campaignId)
    .first<Omit<Scenario, "participants">>();
  return row ? (await withParticipants(env, campaignId, [row]))[0] : null;
}

async function create(request: Request, env: Env, campaignId: string): Promise<Response> {
  const write = await parseWrite(request, env, campaignId);
  if (write instanceof Response) return write;
  if (write.name === undefined) return error(400, `name must be 1 to ${MAX_NAME_CHARS} characters`);
  const id = crypto.randomUUID();
  const now = Date.now();
  const participants = write.participants ?? [];
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO scenario (id, campaign_id, name, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(id, campaignId, write.name, write.notes ?? "", now, now),
    ...insertParticipants(env, campaignId, id, participants),
  ]);
  const scenario: Scenario = {
    id,
    name: write.name,
    notes: write.notes ?? "",
    status: "not_started",
    participants,
    createdAt: now,
  };
  return Response.json(scenario, { status: 201 });
}

async function show(env: Env, campaignId: string, id: string): Promise<Response> {
  const scenario = await read(env, campaignId, id);
  return scenario ? Response.json(scenario) : error(404, "Not found");
}

// Only the fields present change; participants, when present, replace the whole list.
async function update(request: Request, env: Env, campaignId: string, id: string): Promise<Response> {
  const write = await parseWrite(request, env, campaignId);
  if (write instanceof Response) return write;
  const found = await env.DB.prepare("SELECT status FROM scenario WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL")
    .bind(id, campaignId)
    .first<{ status: Status }>();
  if (!found) return error(404, "Not found");
  // Every participant has both Snapshots, so the list is fixed once the Scenario starts.
  if (write.participants !== undefined && found.status !== "not_started") {
    return error(400, "participants cannot change once the Scenario has started");
  }
  // The UPDATE and the participant statements are all guarded by deleted_at IS NULL, so a delete
  // that lands after the check above leaves the trashed Scenario untouched and this answers 404.
  const [updated] = await env.DB.batch([
    env.DB.prepare(
      "UPDATE scenario SET name = COALESCE(?, name), notes = COALESCE(?, notes), updated_at = ? WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL RETURNING id",
    ).bind(write.name ?? null, write.notes ?? null, Date.now(), id, campaignId),
    ...(write.participants === undefined
      ? []
      : [
          // Characters in the trash keep their place, so a restore brings them back into the Scenario.
          env.DB.prepare(
            "DELETE FROM scenario_participant WHERE scenario_id = ? AND campaign_id = ? " +
              "AND character_id IN (SELECT id FROM character WHERE deleted_at IS NULL) " +
              "AND EXISTS (SELECT 1 FROM scenario WHERE id = ? AND campaign_id = ? AND status = 'not_started' AND deleted_at IS NULL)",
          ).bind(id, campaignId, id, campaignId),
          ...insertParticipants(env, campaignId, id, write.participants),
        ]),
  ]);
  if (updated.results.length === 0) return error(404, "Not found");
  return show(env, campaignId, id);
}

// Returns the response for a /api/scenarios... request, or null if the path is not one of ours.
export async function handleScenarios(
  request: Request,
  env: Env,
  campaignId: string,
  pathname: string,
): Promise<Response | null> {
  if (pathname === "/api/scenarios" && request.method === "GET") return list(env, campaignId);
  if (pathname === "/api/scenarios" && request.method === "POST") return create(request, env, campaignId);
  const one = /^\/api\/scenarios\/([A-Za-z0-9-]+)$/.exec(pathname);
  if (one && request.method === "GET") return show(env, campaignId, one[1]);
  if (one && request.method === "PATCH") return update(request, env, campaignId, one[1]);
  return handleSnapshots(request, env, campaignId, pathname, (id) => show(env, campaignId, id));
}

// Also claims /api/snapshots/..., which snapshots.ts answers.
export const isScenarioPath = (pathname: string) =>
  pathname === "/api/scenarios" || pathname.startsWith("/api/scenarios/") || isSnapshotPath(pathname);
