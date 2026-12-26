// The crew of a solo adventure: ordinary characters in the adventure's campaign row, with their sheets.
import { insertCharacter, readImport } from "./characters";
import { hashToken, newToken } from "./tokens";

const MAX_CREW = 20;
const MAX_STYLE = 10; // the sheet's Style boxes, st0 to st9

export type CrewMember = { id: string; name: string | null; concept: string | null; profession: string | null; health: number | null; resolve: number | null; firewall: number | null; style: number; ap: number; rev: number };

const error = (status: number, message: string) => Response.json({ error: message }, { status });
const STYLE_BOXES = Array.from({ length: MAX_STYLE }, (_, i) => `$.st${i}`);
export const STYLE = STYLE_BOXES.map((box) => `(COALESCE(json_extract(sheet, '${box}'), 0) = 1)`).join(" + ");
const COLUMNS = `id, name, concept, profession, health, resolve, firewall, ${STYLE} AS style, CAST(COALESCE(json_extract(sheet, '$.ap'), 0) AS INTEGER) AS ap, rev`;

export async function listCrew(env: Env, campaignId: string): Promise<CrewMember[]> {
  const { results } = await env.DB.prepare(`SELECT ${COLUMNS} FROM character WHERE campaign_id = ? AND deleted_at IS NULL ORDER BY created_at, rowid`).bind(campaignId).all<CrewMember>();
  return results;
}

export const crewMember = (env: Env, campaignId: string, id: string) =>
  env.DB.prepare(`SELECT ${COLUMNS} FROM character WHERE campaign_id = ? AND id = ? AND deleted_at IS NULL`).bind(campaignId, id).first<CrewMember>();

export const crewName = (member: CrewMember) => member.name?.trim() || "(unnamed)";

export const CREW_FULL = `A crew holds ${MAX_CREW} characters`;
export const crewIsFull = async (env: Env, campaignId: string) => (await listCrew(env, campaignId)).length >= MAX_CREW;

// Body: empty for a blank sheet, or {sheet} from a saved file, or {from} to copy one of the player's other characters.
export async function addToCrew(request: Request, env: Env, campaignId: string): Promise<Response> {
  const sheet = await readImport(request, env);
  if (sheet instanceof Response) return sheet;
  if (await crewIsFull(env, campaignId)) return error(409, CREW_FULL);
  const id = crypto.randomUUID();
  // The adventure opens the sheet, so nobody is given this character's own link.
  await insertCharacter(env, id, campaignId, await hashToken(newToken()), sheet).run();
  return Response.json({ id, crew: await listCrew(env, campaignId) }, { status: 201 });
}

// Removed characters are kept for 30 days, as in a group's trash, and can be put back.
export async function setRemoved(env: Env, campaignId: string, id: string, removed: boolean): Promise<Response> {
  const row = await env.DB.prepare(`UPDATE character SET deleted_at = ? WHERE id = ? AND campaign_id = ? AND deleted_at IS ${removed ? "NULL" : "NOT NULL"} RETURNING 1 AS ok`)
    .bind(removed ? Date.now() : null, id, campaignId)
    .first();
  return row ? Response.json({ crew: await listCrew(env, campaignId) }) : error(404, "Not found");
}

// Sets the Style on a sheet by ticking the first boxes, as the sheet's New session does. An open sheet sees a new rev.
export function setStyle(env: Env, id: string, style: number) {
  const boxes = STYLE_BOXES.map((box, i) => `'${box}', json('${i < style}')`).join(", ");
  return env.DB.prepare(`UPDATE character SET sheet = json_set(sheet, ${boxes}), rev = rev + 1, updated_at = ? WHERE id = ?`).bind(Date.now(), id);
}
// D1 binds numbers as REAL, hence the casts.
// Adds a debrief's AP and Rep to a sheet (core p.274). In SQL, so a save made at the same moment is not lost. Rep never goes
// below 0, and stays empty on a character who has none yet. It now differs from what the background gives, so it is marked as
// changed by hand (_ov), and _cred asks the sheet to work out Cred again when it opens.
export function addAdvancement(env: Env, id: string, ap: number, rep: number) {
  const number = (key: string, by: string) => `CAST(MAX(0, CAST(COALESCE(json_extract(sheet, '$.${key}'), 0) AS INTEGER) + ${by}) AS TEXT)`;
  const statements = [env.DB.prepare(`UPDATE character SET sheet = json_set(sheet, '$.ap', ${number("ap", "CAST(?1 AS INTEGER)")}), rev = rev + 1, updated_at = ?2 WHERE id = ?3`).bind(ap, Date.now(), id)];
  if (rep)
    statements.push(
      env.DB.prepare(
        `UPDATE character SET rep = MAX(0, COALESCE(rep, 0) + CAST(?1 AS INTEGER)), sheet = json_set(sheet, '$.rep', ${number("rep", "CAST(?1 AS INTEGER)")}, '$._cred', json('true'), '$._ov', ` +
          "json(IIF(EXISTS (SELECT 1 FROM json_each(sheet, '$._ov') WHERE value = 'rep'), json_extract(sheet, '$._ov'), json_insert(COALESCE(json_extract(sheet, '$._ov'), '[]'), '$[#]', 'rep')))) " +
          "WHERE id = ?2 AND COALESCE(json_extract(sheet, '$.rep'), '') <> ''",
      ).bind(rep, id),
    );
  return statements;
}
export const gained = (style: number) => Math.min(MAX_STYLE, style + 1);
