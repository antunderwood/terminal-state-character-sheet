// GM-only Scenario lifecycle and Snapshot endpoints (ticket 10). scenarios.ts
// hands over the paths below after index.ts has checked the GM token and
// passed in that token's Campaign. Every query is scoped by it, so a Scenario
// or Snapshot of another Campaign answers 404 like a missing id.
//
// A Snapshot is written only by start and end, inside one batch with the
// Scenario status change, and no statement here ever updates one.

import { summarise } from "./roster";

type Kind = "start" | "end";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

// Freezes every participant's Character record as `kind` Snapshots and moves
// the Scenario from `from` to `to`, as one atomic batch. The inserts are guarded
// by the status, so a request that lost a race (the status already moved on)
// writes nothing and the UPDATE returns no row: 409. Null means it worked.
// A participant in the trash also refuses the transition (409): it cannot be frozen, and every
// participant must end up with both Snapshots. NONE_TRASHED is used in both statements of the
// batch, so one trashed participant stops the whole transition.
const NONE_TRASHED =
  "NOT EXISTS (SELECT 1 FROM scenario_participant tp JOIN character tc ON tc.id = tp.character_id AND tc.campaign_id = tp.campaign_id " +
  "WHERE tp.scenario_id = ?1 AND tp.campaign_id = ?2 AND tc.deleted_at IS NOT NULL)";

async function transition(env: Env, campaignId: string, id: string, kind: Kind): Promise<Response | null> {
  const from = kind === "start" ? "not_started" : "running";
  const to = kind === "start" ? "running" : "ended";
  const column = kind === "start" ? "started_at" : "ended_at";
  const now = Date.now();
  const [, update] = await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO scenario_snapshot (id, scenario_id, campaign_id, character_id, kind, sheet, schema_version, rev, taken_at) " +
        "SELECT lower(hex(randomblob(16))), sp.scenario_id, sp.campaign_id, c.id, ?3, c.sheet, c.schema_version, c.rev, ?4 " +
        "FROM scenario_participant sp JOIN character c ON c.id = sp.character_id AND c.campaign_id = sp.campaign_id " +
        "WHERE sp.scenario_id = ?1 AND sp.campaign_id = ?2 " +
        "AND c.deleted_at IS NULL " +
        `AND ${NONE_TRASHED} ` +
        "AND EXISTS (SELECT 1 FROM scenario WHERE id = ?1 AND campaign_id = ?2 AND status = ?5 AND deleted_at IS NULL)",
    ).bind(id, campaignId, kind, now, from),
    env.DB.prepare(
      `UPDATE scenario SET status = ?3, ${column} = ?4, updated_at = ?4 WHERE id = ?1 AND campaign_id = ?2 AND status = ?5 AND deleted_at IS NULL AND ${NONE_TRASHED} RETURNING id`,
    ).bind(id, campaignId, to, now, from),
  ]);
  if (update.results.length > 0) return null;
  const trashed = await env.DB.prepare(
    "SELECT 1 AS found FROM scenario sc WHERE sc.id = ?1 AND sc.campaign_id = ?2 AND sc.deleted_at IS NULL AND sc.status = ?3 AND NOT " + NONE_TRASHED.replace("?1", "sc.id").replace("?2", "sc.campaign_id"),
  )
    .bind(id, campaignId, from)
    .first();
  if (trashed) {
    return error(409, `A participant is in the trash. Restore them from the Trash before you ${kind} the Scenario.`);
  }
  const exists = await env.DB.prepare("SELECT 1 AS found FROM scenario WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL")
    .bind(id, campaignId)
    .first();
  return exists ? error(409, `Scenario is not ${from.replace("_", " ")}`) : error(404, "Not found");
}

async function listSnapshots(env: Env, campaignId: string, id: string): Promise<Response> {
  const found = await env.DB.prepare("SELECT 1 AS found FROM scenario WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL")
    .bind(id, campaignId)
    .first();
  if (!found) return error(404, "Not found");
  const { results } = await env.DB.prepare(
    "SELECT id, character_id AS characterId, kind, rev, schema_version AS schemaVersion, taken_at AS takenAt " +
      "FROM scenario_snapshot WHERE scenario_id = ? AND campaign_id = ? ORDER BY rowid",
  )
    .bind(id, campaignId)
    .all();
  return Response.json({ snapshots: results });
}

type SnapshotRow = {
  id: string;
  scenarioId: string;
  characterId: string;
  kind: Kind;
  sheet: string;
  schemaVersion: number | null;
  rev: number;
  takenAt: number;
};

const findSnapshot = (env: Env, campaignId: string, id: string) =>
  env.DB.prepare(
    "SELECT s.id, s.scenario_id AS scenarioId, s.character_id AS characterId, s.kind, s.sheet, s.schema_version AS schemaVersion, " +
      "s.rev, s.taken_at AS takenAt FROM scenario_snapshot s " +
      "JOIN scenario sc ON sc.id = s.scenario_id AND sc.deleted_at IS NULL " +
      "JOIN character c ON c.id = s.character_id AND c.deleted_at IS NULL " +
      "WHERE s.id = ? AND s.campaign_id = ?",
  )
    .bind(id, campaignId)
    .first<SnapshotRow>();

async function showSnapshot(env: Env, campaignId: string, id: string): Promise<Response> {
  const row = await findSnapshot(env, campaignId, id);
  if (!row) return error(404, "Not found");
  return Response.json({ ...row, sheet: JSON.parse(row.sheet) });
}

// Replaces the live sheet, schema version and Roster summary columns with the
// Snapshot's (a Snapshot of a trashed character or Scenario is hidden: 404), in one UPDATE that also bumps rev, exactly as a save does: any
// editor holding the old revision gets a 409 carrying the new one. The
// Snapshot itself is untouched.
async function restore(env: Env, campaignId: string, id: string): Promise<Response> {
  const row = await findSnapshot(env, campaignId, id);
  if (!row) return error(404, "Not found");
  const s = summarise(JSON.parse(row.sheet));
  const updated = await env.DB.prepare(
    "UPDATE character SET sheet = ?, schema_version = ?, rev = rev + 1, updated_at = ?, " +
      "name = ?, concept = ?, profession = ?, humanity_type = ?, social_status = ?, " +
      "health = ?, resolve = ?, firewall = ?, rep = ?, cred = ? " +
      "WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL RETURNING rev",
  )
    .bind(
      row.sheet,
      row.schemaVersion,
      Date.now(),
      s.name,
      s.concept,
      s.profession,
      s.humanityType,
      s.socialStatus,
      s.health,
      s.resolve,
      s.firewall,
      s.rep,
      s.cred,
      row.characterId,
      campaignId,
    )
    .first<{ rev: number }>();
  if (!updated) return error(404, "Not found");
  return Response.json({ rev: updated.rev });
}

export const isSnapshotPath = (pathname: string) => pathname.startsWith("/api/snapshots/");

// `afterTransition` builds the response for a successful start or end (the
// updated Scenario), so this file does not need to know the Scenario shape.
export async function handleSnapshots(
  request: Request,
  env: Env,
  campaignId: string,
  pathname: string,
  afterTransition: (id: string) => Promise<Response>,
): Promise<Response | null> {
  const lifecycle = /^\/api\/scenarios\/([A-Za-z0-9-]+)\/(start|end|snapshots)$/.exec(pathname);
  if (lifecycle) {
    const [, id, action] = lifecycle;
    if (action === "snapshots" && request.method === "GET") return listSnapshots(env, campaignId, id);
    if (action !== "snapshots" && request.method === "POST") {
      const failed = await transition(env, campaignId, id, action as Kind);
      return failed ?? afterTransition(id);
    }
    return null;
  }
  const one = /^\/api\/snapshots\/([A-Za-z0-9-]+)(\/restore)?$/.exec(pathname);
  if (one && !one[2] && request.method === "GET") return showSnapshot(env, campaignId, one[1]);
  if (one && one[2] && request.method === "POST") return restore(env, campaignId, one[1]);
  return null;
}
