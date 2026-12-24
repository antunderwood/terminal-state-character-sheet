// Trash (ticket 11), GM only. index.ts has already checked that the caller holds a
// GM token and passes in that token's Campaign; every query is scoped by it, so an
// id of another Campaign answers 404 like a missing id.
//
// Delete sets deleted_at; the rest of the Worker hides rows where it is set. Restore
// clears it. purgeTrash (run daily by the scheduled handler) removes rows deleted
// longer ago than the retention window, and everything that references them.

export const RETENTION_DAYS = 30;
export const DAY_MS = 86_400_000;

const error = (status: number, message: string) => Response.json({ error: message }, { status });
const noContent = () => new Response(null, { status: 204 });

const TABLES = { characters: "character", scenarios: "scenario" } as const;
type Plural = keyof typeof TABLES;

// Sets or clears deleted_at on one live (or trashed) item of the Campaign. 404 if it is
// not in the state the action needs (deleting a deleted item or restoring a live one).
async function mark(env: Env, campaignId: string, kind: Plural, id: string, deletedAt: number | null): Promise<Response> {
  const table = TABLES[kind];
  const row = await env.DB.prepare(
    `UPDATE ${table} SET deleted_at = ? WHERE id = ? AND campaign_id = ? AND deleted_at IS ${deletedAt === null ? "NOT NULL" : "NULL"} RETURNING 1 AS ok`,
  )
    .bind(deletedAt, id, campaignId)
    .first();
  return row ? noContent() : error(404, "Not found");
}

async function list(env: Env, campaignId: string, now: number, retentionMs: number): Promise<Response> {
  const { results } = await env.DB.prepare(
    "SELECT 'character' AS kind, id, name, deleted_at AS deletedAt FROM character WHERE campaign_id = ?1 AND deleted_at IS NOT NULL " +
      "UNION ALL SELECT 'scenario', id, name, deleted_at FROM scenario WHERE campaign_id = ?1 AND deleted_at IS NOT NULL " +
      "ORDER BY deletedAt DESC, id",
  )
    .bind(campaignId)
    .all<{ kind: string; id: string; name: string | null; deletedAt: number }>();
  const items = results.map((r) => ({
    ...r,
    daysLeft: Math.max(0, Math.ceil((r.deletedAt + retentionMs - now) / DAY_MS)),
  }));
  return Response.json({ items });
}

const RESTORE = /^\/api\/trash\/(characters|scenarios)\/([A-Za-z0-9-]+)\/restore$/;
const DELETE = /^\/api\/(?:roster\/(characters)|(scenarios))\/([A-Za-z0-9-]+)$/;

// True for the requests handleTrash answers, so index.ts sends only those through GM authorisation.
export const isTrashRoute = (method: string, pathname: string) =>
  (method === "GET" && pathname === "/api/trash") ||
  (method === "POST" && RESTORE.test(pathname)) ||
  (method === "DELETE" && DELETE.test(pathname));

// Returns the response for a trash-related request, or null if the path is not one of ours.
export async function handleTrash(
  request: Request,
  env: Env,
  campaignId: string,
  pathname: string,
): Promise<Response | null> {
  if (pathname === "/api/trash" && request.method === "GET") return list(env, campaignId, Date.now(), RETENTION_DAYS * DAY_MS);
  const restore = RESTORE.exec(pathname);
  if (restore && request.method === "POST") return mark(env, campaignId, restore[1] as Plural, restore[2], null);
  const del = DELETE.exec(pathname);
  if (del && request.method === "DELETE") return mark(env, campaignId, (del[1] ?? del[2]) as Plural, del[3], Date.now());
  return null;
}

// Every table with a campaign_id, those that refer to another one first.
const IN_CAMPAIGN = [
  "scenario_snapshot", "scenario_participant", "scenario", "character", "roll", "link", "solo_note", "solo_item", "solo_aid", "solo_removed", "solo_event", "solo_adventure",
  "saved_campaign", "sign_in_token", "shelf",
];

// Removes every Campaign, character and Scenario deleted before now - retentionMs, after the rows
// that reference them (Scenario participants and Snapshots). The Edit link of a purged character goes
// with its row. now and retentionMs are parameters so tests can move the clock.
export async function purgeTrash(env: Env, now: number, retentionMs: number = RETENTION_DAYS * DAY_MS): Promise<void> {
  const cutoff = now - retentionMs;
  await env.DB.batch([
    // Snapshots (ticket 10) reference both the Scenario and the character, so they go first.
    env.DB.prepare(
      "DELETE FROM scenario_snapshot WHERE scenario_id IN (SELECT id FROM scenario WHERE deleted_at < ?1) " +
        "OR character_id IN (SELECT id FROM character WHERE deleted_at < ?1)",
    ).bind(cutoff),
    env.DB.prepare(
      "DELETE FROM scenario_participant WHERE scenario_id IN (SELECT id FROM scenario WHERE deleted_at < ?1) " +
        "OR character_id IN (SELECT id FROM character WHERE deleted_at < ?1)",
    ).bind(cutoff),
    env.DB.prepare("DELETE FROM scenario WHERE deleted_at < ?").bind(cutoff),
    env.DB.prepare("DELETE FROM character WHERE deleted_at < ?").bind(cutoff),
    // Whole Campaigns and solo adventures (ADR 0011): everything in them, then their own rows.
    ...IN_CAMPAIGN.map((table) => env.DB.prepare(`DELETE FROM ${table} WHERE campaign_id IN (SELECT id FROM campaign WHERE deleted_at < ?)`).bind(cutoff)),
    env.DB.prepare("DELETE FROM campaign WHERE deleted_at < ?").bind(cutoff),
  ]);
}
