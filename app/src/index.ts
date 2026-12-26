import sheet from "../../terminal-state-character-sheet.html";
import { HOST_SCRIPT } from "./host-script";
import { MAX_SHEET_CHARS, handleOwn, insertCharacter, readImport, shelfCharacter } from "./characters";
import { summarise } from "./roster";
import { sheetProblem } from "./sheet-validation";
import { handlePush, handleRolls, handleShow, purgeRolls } from "./rolls";
import { handleScenarios, isScenarioPath } from "./scenarios";
import { handleSolo, isSoloPath, rerollOnSheet, serveSoloPage, soloCharacter, tellRoll } from "./solo";
import { handleAccount, mayReferee, purgeSignIn, savedCampaignId, saveStatement, sessionEmail } from "./account";
import { handleTable, isTablePath, listCharacters, spendStyle } from "./table";
import { GROUP_POINTS, testPointsOn } from "./test-points";
import { hashToken, newToken } from "./tokens";
import { DAY_MS, RETENTION_DAYS, handleTrash, isTrashRoute, purgeTrash } from "./trash";

const MAX_BODY_CHARS = 4096;
const MAX_NAME_CHARS = 100;

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

async function readName(request: Request): Promise<string | Response> {
  const text = await request.text();
  if (text.length > MAX_BODY_CHARS) return error(413, "Request too large");
  let name: unknown;
  try {
    name = (JSON.parse(text) as { name?: unknown }).name;
  } catch {
    return error(400, "Body must be JSON");
  }
  if (typeof name !== "string" || !name.trim() || name.trim().length > MAX_NAME_CHARS) {
    return error(400, `name must be 1 to ${MAX_NAME_CHARS} characters`);
  }
  return name.trim();
}

// Only for listed addresses, as solo adventures are: a Referee's page shows text from the core rulebook (ADR 0004).
async function createCampaign(request: Request, env: Env): Promise<Response> {
  const email = await sessionEmail(request, env);
  if (!email) return error(401, "Sign in first to create a Campaign");
  if (!mayReferee(env, email)) return error(403, "This email address is not on the list of Referees. Ask whoever runs this site to add it");
  const name = await readName(request);
  if (name instanceof Response) return name;

  const id = crypto.randomUUID();
  const gmToken = newToken();
  const joinToken = newToken();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO campaign (id, name, created_at) VALUES (?, ?, ?)").bind(id, name, now),
    env.DB.prepare("INSERT INTO link (token_hash, campaign_id, kind, created_at) VALUES (?, ?, 'gm', ?)").bind(
      await hashToken(gmToken),
      id,
      now,
    ),
    env.DB.prepare("INSERT INTO link (token_hash, campaign_id, kind, created_at, token) VALUES (?, ?, 'join', ?, ?)").bind(
      await hashToken(joinToken),
      id,
      now,
      joinToken,
    ),
    saveStatement(env, id, email),
  ]);
  const origin = new URL(request.url).origin;
  return Response.json(
    { id, name, gmLink: `${origin}/#gm=${gmToken}`, joinLink: `${origin}/#join=${joinToken}` },
    { status: 201 },
  );
}

type Caller =
  | { kind: "gm"; name: string; campaignId: string }
  | { kind: "join"; name: string; campaignId: string }
  | { kind: "edit"; name: string; characterId: string; campaignId: string; solo?: true; meters?: { surveillance: number; survival: number } };

// Looks up the token header. Returns who is calling, or the rejecting
// response: 401 for a missing or unknown token, or one of a deleted Campaign. Without a token, a signed-in caller is the GM of a
// Campaign saved to their address, named in x-campaign.
async function identify(request: Request, env: Env): Promise<Caller | Response> {
  // The sheet of a solo adventure's crew, which the adventure opens (ADR 0006), or of a character on the signed-in
  // person's shelf (ADR 0010): there is no Edit link to keep.
  const crew = request.headers.get("x-character");
  if (crew) return (await soloCharacter(request, env, crew)) ?? (await shelfCharacter(request, env, crew)) ?? error(401, "Unknown link token");
  const token = request.headers.get("x-link-token");
  if (!token) {
    const id = await savedCampaignId(request, env);
    // A solo adventure is a campaign row too, but never a group Campaign with a GM.
    const saved = id && (await env.DB.prepare("SELECT name FROM campaign WHERE id = ? AND id NOT IN (SELECT campaign_id FROM solo_adventure)").bind(id).first<{ name: string }>());
    return saved ? { kind: "gm", name: saved.name, campaignId: id } : error(401, "Missing link token");
  }
  const hash = await hashToken(token);
  const link = await env.DB.prepare(
    "SELECT link.kind AS kind, campaign.name AS name, campaign.id AS campaignId FROM link JOIN campaign ON campaign.id = link.campaign_id WHERE link.token_hash = ? AND campaign.deleted_at IS NULL",
  )
    .bind(hash)
    .first<{ kind: "gm" | "join"; name: string; campaignId: string }>();
  if (link) return link;
  const character = await env.DB.prepare(
    "SELECT character.id AS characterId, campaign.name AS name, campaign.id AS campaignId FROM character JOIN campaign ON campaign.id = character.campaign_id WHERE character.edit_token_hash = ? AND character.deleted_at IS NULL AND campaign.deleted_at IS NULL",
  )
    .bind(hash)
    .first<{ characterId: string; name: string; campaignId: string }>();
  if (character) return { kind: "edit", ...character };
  return error(401, "Unknown link token");
}

// Like identify, but 403 unless the token is of the wanted kind.
async function authorise<K extends Caller["kind"]>(
  request: Request,
  env: Env,
  kind: K,
): Promise<Extract<Caller, { kind: K }> | Response> {
  const caller = await identify(request, env);
  if (caller instanceof Response) return caller;
  if (caller.kind !== kind) return error(403, "This link cannot do that");
  return caller as Extract<Caller, { kind: K }>;
}

// What any link may know about its Campaign. The id lets a browser match characters to Campaigns; it opens nothing.
async function campaignInfo(env: Env, caller: Caller) {
  return { id: caller.campaignId, name: caller.name, partyView: await partyViewOn(env, caller.campaignId) };
}

// GM link only. joinLink is null for a Campaign made before Join tokens were kept (migration 0011).
async function showCampaign(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "gm");
  if (caller instanceof Response) return caller;
  const link = await env.DB.prepare("SELECT token FROM link WHERE campaign_id = ? AND kind = 'join'")
    .bind(caller.campaignId)
    .first<{ token: string | null }>();
  const joinLink = link?.token ? `${new URL(request.url).origin}/#join=${link.token}` : null;
  return Response.json({ ...(await campaignInfo(env, caller)), joinLink });
}

async function renameCampaign(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "gm");
  if (caller instanceof Response) return caller;
  const name = await readName(request);
  if (name instanceof Response) return name;
  await env.DB.prepare("UPDATE campaign SET name = ? WHERE id = ?").bind(name, caller.campaignId).run();
  return Response.json({ name });
}

async function showJoin(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "join");
  if (caller instanceof Response) return caller;
  // An older Campaign's token is first kept here, when its Join link is opened.
  const token = request.headers.get("x-link-token") ?? "";
  await env.DB.prepare("UPDATE link SET token = ? WHERE token_hash = ? AND kind = 'join' AND token IS NULL")
    .bind(token, await hashToken(token))
    .run();
  return Response.json(await campaignInfo(env, caller));
}

async function joinCampaign(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "join");
  if (caller instanceof Response) return caller;
  const sheet = await readImport(request, env);
  if (sheet instanceof Response) return sheet;
  const token = newToken();
  const id = crypto.randomUUID();
  await insertCharacter(env, id, caller.campaignId, await hashToken(token), sheet).run();
  return Response.json({ id, editLink: `${new URL(request.url).origin}/#edit=${token}` }, { status: 201 });
}

async function loadCharacter(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "edit");
  if (caller instanceof Response) return caller;
  const row = await env.DB.prepare("SELECT sheet, rev FROM character WHERE id = ?")
    .bind(caller.characterId)
    .first<{ sheet: string; rev: number }>();
  if (!row) return error(404, "Not found");
  return Response.json({ sheet: JSON.parse(row.sheet), rev: row.rev, id: caller.characterId, campaign: await campaignInfo(env, caller) });
}

// Body: {sheet, baseRev} saves only if baseRev is still the current revision
// (409 with the current rev otherwise); {sheet, overwrite: true} saves on top
// of whatever is current. One of the two is required. The Roster summary
// columns are recomputed in the same atomic statement. Used for an Edit token
// (own character) and for a GM token (any character of its Campaign: pass
// campaignId so no other Campaign's character matches).
async function saveSheet(request: Request, env: Env, characterId: string, campaignId?: string): Promise<Response> {
  const text = await request.text();
  if (text.length > MAX_SHEET_CHARS) return error(413, "Sheet too large");
  let body: { sheet?: unknown; baseRev?: unknown; overwrite?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return error(400, "Body must be JSON");
  }
  const { sheet, baseRev, overwrite } = body;
  const problem = sheetProblem(sheet);
  if (problem) return error(400, problem);
  if (overwrite !== true && !Number.isInteger(baseRev)) return error(400, "baseRev (integer) or overwrite: true is required");
  const version = (sheet as { _v?: unknown })._v;
  const s = summarise(sheet as Record<string, unknown>);
  const scope = " AND deleted_at IS NULL" + (campaignId === undefined ? "" : " AND campaign_id = ?");
  const scopeBinds = campaignId === undefined ? [] : [campaignId];
  // One atomic statement: the revision check and the write cannot be split by another save.
  const row = await env.DB.prepare(
    "UPDATE character SET sheet = ?, schema_version = ?, rev = rev + 1, updated_at = ?, " +
      "name = ?, concept = ?, profession = ?, humanity_type = ?, social_status = ?, " +
      "health = ?, resolve = ?, firewall = ?, rep = ?, cred = ? " +
      `WHERE id = ?${scope} AND (? = 1 OR rev = ?) RETURNING rev`,
  )
    .bind(
      JSON.stringify(sheet),
      Number.isInteger(version) ? version : null,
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
      characterId,
      ...scopeBinds,
      overwrite === true ? 1 : 0,
      overwrite === true ? 0 : (baseRev as number),
    )
    .first<{ rev: number }>();
  if (row) return Response.json({ rev: row.rev });
  const current = await env.DB.prepare(`SELECT rev FROM character WHERE id = ?${scope}`)
    .bind(characterId, ...scopeBinds)
    .first<{ rev: number }>();
  if (!current) return error(404, "Not found");
  return Response.json({ error: "Character changed since it was loaded", rev: current.rev }, { status: 409 });
}

async function saveCharacter(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "edit");
  if (caller instanceof Response) return caller;
  return saveSheet(request, env, caller.characterId);
}

// ---- GM: Roster and editing any character of the GM's own Campaign ----
// Characters of other Campaigns answer 404, the same as a missing id, so the GM
// token (not the id) is the authority and ids reveal nothing.

async function listRoster(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "gm");
  if (caller instanceof Response) return caller;
  return Response.json({ characters: await listCharacters(env, caller.campaignId) });
}

async function addCharacter(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "gm");
  if (caller instanceof Response) return caller;
  const sheet = await readImport(request, env);
  if (sheet instanceof Response) return sheet;
  const token = newToken();
  const id = crypto.randomUUID();
  await insertCharacter(env, id, caller.campaignId, await hashToken(token), sheet).run();
  return Response.json({ id, editLink: `${new URL(request.url).origin}/#edit=${token}` }, { status: 201 });
}

async function loadGmCharacter(request: Request, env: Env, id: string): Promise<Response> {
  const caller = await authorise(request, env, "gm");
  if (caller instanceof Response) return caller;
  const row = await env.DB.prepare("SELECT sheet, rev FROM character WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL")
    .bind(id, caller.campaignId)
    .first<{ sheet: string; rev: number }>();
  if (!row) return error(404, "Not found");
  return Response.json({ sheet: JSON.parse(row.sheet), rev: row.rev });
}

async function saveGmCharacter(request: Request, env: Env, id: string): Promise<Response> {
  const caller = await authorise(request, env, "gm");
  if (caller instanceof Response) return caller;
  return saveSheet(request, env, id, caller.campaignId);
}

// ---- Party view (spec #19) ----
// Off by default. The GM link switches it; with it on, a Join or Edit link can read a summary
// of the Campaign's live characters: name, Concept, Profession and Humanity type, nothing else.

async function partyViewOn(env: Env, campaignId: string): Promise<boolean> {
  const row = await env.DB.prepare("SELECT party_view AS on_ FROM campaign WHERE id = ?")
    .bind(campaignId)
    .first<{ on_: number }>();
  return row?.on_ === 1;
}

async function setPartyView(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "gm");
  if (caller instanceof Response) return caller;
  let on: unknown;
  try {
    on = (JSON.parse(await request.text()) as { on?: unknown }).on;
  } catch {
    return error(400, "Body must be JSON");
  }
  if (typeof on !== "boolean") return error(400, "on (true or false) is required");
  await env.DB.prepare("UPDATE campaign SET party_view = ? WHERE id = ?").bind(on ? 1 : 0, caller.campaignId).run();
  return Response.json({ partyView: on });
}

async function getParty(request: Request, env: Env): Promise<Response> {
  const caller = await identify(request, env);
  if (caller instanceof Response) return caller;
  if (caller.kind === "gm") return error(403, "This link cannot do that");
  if (!(await partyViewOn(env, caller.campaignId))) return error(403, "The Referee has not shared the party");
  const { results } = await env.DB.prepare(
    "SELECT id, name, concept, profession, humanity_type AS humanityType FROM character " +
      "WHERE campaign_id = ? AND deleted_at IS NULL ORDER BY created_at, id",
  )
    .bind(caller.campaignId)
    .all<{ id: string; name: string | null; concept: string | null; profession: string | null; humanityType: string | null }>();
  const own = caller.kind === "edit" ? caller.characterId : null;
  return Response.json({
    characters: results.map(({ id, ...summary }) => ({ ...summary, mine: id === own })),
  });
}

// ---- Re-issue links (GM only) ----
// Each swaps the stored hash in one UPDATE, so the old token stops working at once
// and never coexists with the new one. The new link is returned this once.

async function reissueGmLink(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "gm");
  if (caller instanceof Response) return caller;
  const token = newToken();
  const old = request.headers.get("x-link-token");
  // A signed-in GM has no token to match, and replaces whatever the link is now.
  const row = await env.DB.prepare("UPDATE link SET token_hash = ?1 WHERE campaign_id = ?2 AND kind = 'gm' AND (?3 IS NULL OR token_hash = ?3) RETURNING 1 AS ok")
    .bind(await hashToken(token), caller.campaignId, old ? await hashToken(old) : null)
    .first();
  // Lost a race with another re-issue: the token we were given is already dead.
  if (!row) return error(401, "Unknown link token");
  return Response.json({ gmLink: `${new URL(request.url).origin}/#gm=${token}` });
}

async function reissueJoinLink(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "gm");
  if (caller instanceof Response) return caller;
  const token = newToken();
  await env.DB.prepare("UPDATE link SET token_hash = ?, token = ? WHERE campaign_id = ? AND kind = 'join'")
    .bind(await hashToken(token), token, caller.campaignId)
    .run();
  return Response.json({ joinLink: `${new URL(request.url).origin}/#join=${token}` });
}

async function reissueEditLink(request: Request, env: Env, id: string): Promise<Response> {
  const caller = await authorise(request, env, "gm");
  if (caller instanceof Response) return caller;
  const token = newToken();
  const row = await env.DB.prepare("UPDATE character SET edit_token_hash = ? WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL RETURNING 1 AS ok")
    .bind(await hashToken(token), id, caller.campaignId)
    .first();
  if (!row) return error(404, "Not found");
  return Response.json({ editLink: `${new URL(request.url).origin}/#edit=${token}` });
}

// Shown by chat apps when someone shares a link. The token is in the fragment, so the server cannot tell which link it is.
const PREVIEW =
  '<meta property="og:site_name" content="Terminal State"><meta property="og:title" content="Terminal State RPG">' +
  '<meta property="og:description" content="Open this link to join your group, run your Campaign or play your character. No account needed.">';

function servePage(env: Env): Response {
  const points = testPointsOn(env) ? `<script>window.TSGroupPoints=${JSON.stringify(GROUP_POINTS)}</script>` : "";
  return new HTMLRewriter()
    .on("head", {
      element(head) {
        head.append(PREVIEW, { html: true });
      },
    })
    .on("body", {
      element(body) {
        body.append(points + HOST_SCRIPT, { html: true });
      },
    })
    .transform(
      new Response(sheet, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          // The page is per deploy and links live in the fragment: never cache, never leak a referrer.
          "cache-control": "no-store",
          "referrer-policy": "no-referrer",
        },
      }),
    );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/" && request.method === "GET") return servePage(env);
    if (pathname === "/solo" && request.method === "GET") return serveSoloPage(env);
    if (isSoloPath(pathname)) return handleSolo(request, env, pathname);
    const account = await handleAccount(request, env, pathname);
    if (account) return account;
    const own = await handleOwn(request, env, pathname);
    if (own) return own;
    if (pathname === "/api/campaigns" && request.method === "POST") return createCampaign(request, env);
    if (pathname === "/api/campaign" && request.method === "GET") return showCampaign(request, env);
    if (pathname === "/api/campaign/name" && request.method === "PUT") return renameCampaign(request, env);
    if (pathname === "/api/join" && request.method === "GET") return showJoin(request, env);
    if (pathname === "/api/campaign/party-view" && request.method === "PUT") return setPartyView(request, env);
    if (pathname === "/api/party" && request.method === "GET") return getParty(request, env);
    if (pathname === "/api/join" && request.method === "POST") return joinCampaign(request, env);
    if (pathname === "/api/character" && request.method === "GET") return loadCharacter(request, env);
    if (pathname === "/api/character" && request.method === "PUT") return saveCharacter(request, env);
    if (pathname === "/api/roster" && request.method === "GET") return listRoster(request, env);
    if (pathname === "/api/roster/characters" && request.method === "POST") return addCharacter(request, env);
    const gmCharacter = /^\/api\/roster\/characters\/([A-Za-z0-9-]+)$/.exec(pathname);
    if (gmCharacter && request.method === "GET") return loadGmCharacter(request, env, gmCharacter[1]);
    if (gmCharacter && request.method === "PUT") return saveGmCharacter(request, env, gmCharacter[1]);
    if (isTrashRoute(request.method, pathname)) {
      const caller = await authorise(request, env, "gm");
      if (caller instanceof Response) return caller;
      const response = await handleTrash(request, env, caller.campaignId, pathname);
      if (response) return response;
    }
    if (isTablePath(pathname)) {
      const caller = await authorise(request, env, "gm");
      return caller instanceof Response ? caller : handleTable(request, env, caller.campaignId, pathname);
    }
    if (isScenarioPath(pathname)) {
      const caller = await authorise(request, env, "gm");
      if (caller instanceof Response) return caller;
      const response = await handleScenarios(request, env, caller.campaignId, pathname);
      if (response) return response;
    }
    if (pathname === "/api/rolls") {
      const caller = await identify(request, env);
      if (caller instanceof Response) return caller;
      const response = await handleRolls(request, env, caller);
      return caller.kind === "edit" && caller.solo && request.method === "POST" ? tellRoll(env, caller, response) : response;
    }
    if (pathname === "/api/style" && request.method === "POST") {
      const caller = await identify(request, env);
      return caller instanceof Response ? caller : spendStyle(request, env, caller);
    }
    const pushRoll = /^\/api\/rolls\/([A-Za-z0-9-]+)\/push$/.exec(pathname);
    if (pushRoll) {
      const caller = await identify(request, env);
      if (caller instanceof Response) return caller;
      const response = await handlePush(request, env, caller, pushRoll[1]);
      return caller.kind === "edit" && caller.solo ? tellRoll(env, caller, response) : response;
    }
    const showRoll = /^\/api\/rolls\/([A-Za-z0-9-]+)\/show$/.exec(pathname);
    if (showRoll && request.method === "POST") {
      const caller = await identify(request, env);
      return caller instanceof Response ? caller : handleShow(env, caller, showRoll[1]);
    }
    const reroll = /^\/api\/rolls\/([A-Za-z0-9-]+)\/reroll$/.exec(pathname);
    if (reroll) {
      const caller = await identify(request, env);
      if (caller instanceof Response) return caller;
      return caller.kind === "edit" && caller.solo ? rerollOnSheet(request, env, caller, reroll[1]) : error(403, "Only a solo roll can be made again");
    }
    if (pathname === "/api/reissue/gm" && request.method === "POST") return reissueGmLink(request, env);
    if (pathname === "/api/reissue/join" && request.method === "POST") return reissueJoinLink(request, env);
    const reissueEdit = /^\/api\/roster\/characters\/([A-Za-z0-9-]+)\/reissue$/.exec(pathname);
    if (reissueEdit && request.method === "POST") return reissueEditLink(request, env, reissueEdit[1]);
    return error(404, "Not found");
  },
  // Daily cron (wrangler.jsonc): purge old trash and rolls, and expired sign-ins.
  scheduled(controller, env, ctx): void {
    ctx.waitUntil(
      Promise.allSettled([
        purgeTrash(env, controller.scheduledTime),
        purgeRolls(env, controller.scheduledTime, RETENTION_DAYS * DAY_MS),
        purgeSignIn(env, controller.scheduledTime),
      ]),
    );
  },
} satisfies ExportedHandler<Env>;
