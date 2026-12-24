// Adding a character, blank, from a saved sheet or as a copy: shared by group Campaigns (index.ts) and solo adventures (crew.ts).
// Also the list of everything the signed-in person may copy from.
import { sessionEmail } from "./account";
import { summarise } from "./roster";
import { sheetProblem } from "./sheet-validation";

export const MAX_SHEET_CHARS = 1_000_000;

const error = (status: number, message: string) => Response.json({ error: message }, { status });

// Every live character in the Campaigns and adventures saved to an address. The address is bound as ?1.
const OWN =
  "FROM saved_campaign JOIN campaign ON campaign.id = saved_campaign.campaign_id JOIN character ON character.campaign_id = campaign.id " +
  "WHERE saved_campaign.email = ?1 AND character.deleted_at IS NULL";

export async function listOwn(request: Request, env: Env): Promise<Response> {
  const email = await sessionEmail(request, env);
  if (!email) return Response.json({ email: null, characters: [] });
  const { results } = await env.DB.prepare(
    "SELECT character.id AS id, character.name AS name, concept, profession, campaign.id AS campaignId, campaign.name AS campaign, " +
      `CASE WHEN campaign.id IN (SELECT campaign_id FROM solo_adventure) THEN 'solo' ELSE 'campaign' END AS kind ${OWN} ` +
      "ORDER BY campaign.created_at DESC, campaign.id, character.created_at, character.rowid",
  )
    .bind(email)
    .all();
  return Response.json({ email, characters: results });
}

// The sheet of a character on that list. The session decides, even when a link token opens the place it is copied to (ADR 0009).
async function ownSheet(request: Request, env: Env, id: unknown): Promise<Record<string, unknown> | Response> {
  const email = typeof id === "string" && (await sessionEmail(request, env));
  const row = email && (await env.DB.prepare(`SELECT sheet ${OWN} AND character.id = ?2`).bind(email, id).first<{ sheet: string }>());
  return row ? JSON.parse(row.sheet) : error(404, "That character is not in anything saved to your email");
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
