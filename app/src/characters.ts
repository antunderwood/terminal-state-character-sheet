// Adding a character, blank, from a saved sheet or as a copy: shared by group Campaigns (index.ts) and solo adventures (crew.ts).
// Also the characters of the signed-in person: the list of them all, and those kept outside any Campaign (ADR 0010).
import { sessionEmail } from "./account";
import { CREW_FULL, crewIsFull } from "./crew";
import { summarise } from "./roster";
import { sheetProblem } from "./sheet-validation";
import { hashToken, newToken } from "./tokens";

export const MAX_SHEET_CHARS = 1_000_000;

const error = (status: number, message: string) => Response.json({ error: message }, { status });

// Every live character in the Campaigns and adventures saved to an address, or on its shelf. The address is bound as ?1.
const OWN =
  "FROM (SELECT campaign_id, archived_at FROM saved_campaign WHERE email = ?1 UNION SELECT campaign_id, NULL FROM shelf WHERE email = ?1) AS mine " +
  "JOIN campaign ON campaign.id = mine.campaign_id JOIN character ON character.campaign_id = campaign.id " +
  "WHERE character.deleted_at IS NULL AND campaign.deleted_at IS NULL";

const IS_GROUP = "(campaign.id NOT IN (SELECT campaign_id FROM solo_adventure) AND campaign.id NOT IN (SELECT campaign_id FROM shelf))";
const SHEET_COLUMNS = "sheet, schema_version, name, concept, profession, humanity_type, social_status, health, resolve, firewall, rep, cred";

async function listOwn(request: Request, env: Env): Promise<Response> {
  const email = await sessionEmail(request, env);
  if (!email) return Response.json({ email: null, characters: [] });
  const { results } = await env.DB.prepare(
    "SELECT character.id AS id, character.name AS name, concept, profession, campaign.id AS campaignId, campaign.name AS campaign, " +
      `CASE WHEN campaign.id IN (SELECT campaign_id FROM solo_adventure) THEN 'solo' WHEN campaign.id IN (SELECT campaign_id FROM shelf) THEN 'shelf' ELSE 'campaign' END AS kind, mine.archived_at IS NOT NULL AS archived ${OWN} ` +
      "ORDER BY kind = 'shelf' DESC, campaign.created_at DESC, campaign.id, character.created_at, character.rowid",
  )
    .bind(email)
    .all<{ archived: number }>();
  return Response.json({ email, characters: results.map((c) => ({ ...c, archived: c.archived === 1 })) });
}

// ---- The shelf: characters outside any Campaign ----

// Body as for any new character. The shelf is made with its first one; the batch is one transaction, so there is never a second.
async function addToShelf(request: Request, env: Env): Promise<Response> {
  const email = await sessionEmail(request, env);
  if (!email) return error(401, "Sign in first");
  const sheet = await readImport(request, env);
  if (sheet instanceof Response) return sheet;
  const id = crypto.randomUUID();
  // The person opens it by signing in, so nobody is given its own link.
  await insertCharacter(env, id, await shelfOf(env, email), await hashToken(newToken()), sheet).run();
  return Response.json({ id }, { status: 201 });
}

async function shelfOf(env: Env, email: string): Promise<string> {
  const shelfId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO campaign (id, name, created_at) SELECT ?1, 'My characters', ?2 WHERE NOT EXISTS (SELECT 1 FROM shelf WHERE email = ?3)").bind(shelfId, Date.now(), email),
    env.DB.prepare("INSERT INTO shelf (email, campaign_id) SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM shelf WHERE email = ?1)").bind(email, shelfId),
  ]);
  return (await env.DB.prepare("SELECT campaign_id AS id FROM shelf WHERE email = ?").bind(email).first<{ id: string }>())!.id;
}

// ---- Copying or moving from the list (ADR 0012) ----

// Body: {to, move}. to is the id of a Campaign or adventure saved to the person's address, or "shelf". The session is the
// only authority, for both ends. A move is a copy whose original goes to the trash of the place it left, as Rolls,
// Snapshots and the story there refer to it.
async function place(request: Request, env: Env, id: string): Promise<Response> {
  const email = await sessionEmail(request, env);
  if (!email) return error(401, "Sign in first");
  let to: unknown, move: unknown;
  try {
    ({ to, move } = JSON.parse(await request.text()) as { to?: unknown; move?: unknown });
  } catch {
    return error(400, "Body must be JSON");
  }
  if (typeof to !== "string" || typeof move !== "boolean") return error(400, "to and move (true or false) are required");
  const from = await env.DB.prepare(`SELECT campaign.id AS id, ${IS_GROUP} AS isGroup ${OWN} AND character.id = ?2`).bind(email, id).first<{ id: string; isGroup: number }>();
  if (!from) return error(404, "That character is not one of yours");
  const target =
    to === "shelf"
      ? { id: await shelfOf(env, email), isGroup: 0, isSolo: 0 }
      : await env.DB.prepare(
          `SELECT campaign.id AS id, ${IS_GROUP} AS isGroup, campaign.id IN (SELECT campaign_id FROM solo_adventure) AS isSolo ` +
            "FROM saved_campaign JOIN campaign ON campaign.id = saved_campaign.campaign_id WHERE email = ? AND campaign.id = ? AND campaign.deleted_at IS NULL",
        )
          .bind(email, to)
          .first<{ id: string; isGroup: number; isSolo: number }>();
  if (!target) return error(404, "That campaign is not one of yours");
  if (target.id === from.id) return error(400, "The character is already there");
  if (target.isSolo && (await crewIsFull(env, target.id))) return error(409, CREW_FULL);

  const copyId = crypto.randomUUID();
  const now = Date.now();
  // Between two group Campaigns a player's Edit link moves too, so it opens the character where it now is. Elsewhere
  // sheets have no Edit link. The hash is unique, so it is marked until the original has given it up.
  const keepsLink = move && from.isGroup === 1 && target.isGroup === 1;
  const live = "WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL";
  const [made] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO character (id, campaign_id, edit_token_hash, rev, created_at, updated_at, ${SHEET_COLUMNS}) ` +
        `SELECT ?, ?, ${keepsLink ? "'moving:' || edit_token_hash" : "?"}, 1, ?, ?, ${SHEET_COLUMNS} FROM character ${live} RETURNING id`,
    ).bind(copyId, target.id, ...(keepsLink ? [] : [await hashToken(newToken())]), now, now, id, from.id),
    ...(move ? [env.DB.prepare(`UPDATE character SET deleted_at = ?, edit_token_hash = ? ${live}`).bind(now, await hashToken(newToken()), id, from.id)] : []),
    ...(keepsLink ? [env.DB.prepare("UPDATE character SET edit_token_hash = substr(edit_token_hash, 8) WHERE id = ?").bind(copyId)] : []),
  ]);
  return made.results.length ? Response.json({ id: copyId }, { status: 201 }) : error(404, "That character is not one of yours");
}

const ON_SHELF = "campaign_id = (SELECT campaign_id FROM shelf WHERE email = ?)";

// Who a sheet's calls speak for: the character named in x-character, if it is on the signed-in person's shelf.
export async function shelfCharacter(request: Request, env: Env, characterId: string) {
  const email = await sessionEmail(request, env);
  const row = email && (await env.DB.prepare(`SELECT campaign_id AS campaignId FROM character WHERE id = ? AND deleted_at IS NULL AND ${ON_SHELF}`).bind(characterId, email).first<{ campaignId: string }>());
  return row ? { kind: "edit" as const, name: "My characters", characterId, campaignId: row.campaignId } : null;
}

// Removed characters are kept for 30 days, as in a group's trash, and can be put back.
async function setShelfRemoved(request: Request, env: Env, id: string, removed: boolean): Promise<Response> {
  const email = await sessionEmail(request, env);
  if (!email) return error(401, "Sign in first");
  const row = await env.DB.prepare(`UPDATE character SET deleted_at = ? WHERE id = ? AND deleted_at IS ${removed ? "NULL" : "NOT NULL"} AND ${ON_SHELF} RETURNING 1 AS ok`)
    .bind(removed ? Date.now() : null, id, email)
    .first();
  return row ? new Response(null, { status: 204 }) : error(404, "Not found");
}

// Returns null if the request is not one of ours.
export async function handleOwn(request: Request, env: Env, pathname: string): Promise<Response | null> {
  if (pathname === "/api/characters" && request.method === "GET") return listOwn(request, env);
  if (pathname === "/api/characters" && request.method === "POST") return addToShelf(request, env);
  const placed = /^\/api\/characters\/([A-Za-z0-9-]+)\/place$/.exec(pathname);
  if (placed && request.method === "POST") return place(request, env, placed[1]);
  const one = /^\/api\/characters\/([A-Za-z0-9-]+)(\/restore)?$/.exec(pathname);
  if (one && request.method === (one[2] ? "POST" : "DELETE")) return setShelfRemoved(request, env, one[1], !one[2]);
  return null;
}

// The sheet of a character on that list. The session decides, even when a link token opens the place it is copied to (ADR 0009).
async function ownSheet(request: Request, env: Env, id: unknown): Promise<Record<string, unknown> | Response> {
  const email = typeof id === "string" && (await sessionEmail(request, env));
  const row = email && (await env.DB.prepare(`SELECT sheet ${OWN} AND character.id = ?2`).bind(email, id).first<{ sheet: string }>());
  return row ? JSON.parse(row.sheet) : error(404, "That character is not one of yours");
}

// Optional import: an empty body means a blank character; otherwise the body is
// {sheet}, validated like a save (shape checked, size capped), or {from}, the id of
// one of the signed-in person's characters, whose sheet is copied as it is.
export async function readImport(request: Request, env: Env): Promise<Record<string, unknown> | Response> {
  const text = await request.text();
  if (text.trim() === "") return {};
  if (text.length > MAX_SHEET_CHARS + 100) return error(413, "Sheet too large");
  let sheet: unknown, from: unknown;
  try {
    ({ sheet, from } = JSON.parse(text) as { sheet?: unknown; from?: unknown });
  } catch {
    return error(400, "Body must be JSON");
  }
  if (from !== undefined) return ownSheet(request, env, from);
  if (sheet === undefined) return {};
  if (JSON.stringify(sheet).length > MAX_SHEET_CHARS) return error(413, "Sheet too large");
  const problem = sheetProblem(sheet);
  if (problem) return error(400, problem);
  return sheet as Record<string, unknown>;
}

// New character with the given sheet; schema version and Roster summary columns
// are filled as a save does.
export function insertCharacter(env: Env, id: string, campaignId: string, tokenHash: string, sheet: Record<string, unknown>) {
  const s = summarise(sheet);
  const now = Date.now();
  const version = sheet._v;
  return env.DB.prepare(
    "INSERT INTO character (id, campaign_id, edit_token_hash, sheet, schema_version, rev, created_at, updated_at, " +
      "name, concept, profession, humanity_type, social_status, health, resolve, firewall, rep, cred) " +
      "VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(
    id,
    campaignId,
    tokenHash,
    JSON.stringify(sheet),
    Number.isInteger(version) ? version : null,
    now,
    now,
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
  );
}
