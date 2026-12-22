// Adding a character, blank or from a saved sheet: shared by group Campaigns (index.ts) and solo adventures (crew.ts).
import { summarise } from "./roster";
import { sheetProblem } from "./sheet-validation";

export const MAX_SHEET_CHARS = 1_000_000;

const error = (status: number, message: string) => Response.json({ error: message }, { status });

// Optional import: an empty body means a blank character; otherwise the body is
// {sheet} and the sheet is validated like a save (shape checked, size capped).
export async function readImport(request: Request): Promise<Record<string, unknown> | Response> {
  const text = await request.text();
  if (text.trim() === "") return {};
  if (text.length > MAX_SHEET_CHARS + 100) return error(413, "Sheet too large");
  let sheet: unknown;
  try {
    sheet = (JSON.parse(text) as { sheet?: unknown }).sheet;
  } catch {
    return error(400, "Body must be JSON");
  }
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
