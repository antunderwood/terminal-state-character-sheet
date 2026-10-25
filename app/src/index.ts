import sheet from "../../terminal-state-character-sheet.html";
import { HOST_SCRIPT } from "./host-script";

const MAX_BODY_CHARS = 4096;
const MAX_NAME_CHARS = 100;
const MAX_SHEET_CHARS = 1_000_000;

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

async function createCampaign(request: Request, env: Env): Promise<Response> {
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
  name = name.trim();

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
    env.DB.prepare("INSERT INTO link (token_hash, campaign_id, kind, created_at) VALUES (?, ?, 'join', ?)").bind(
      await hashToken(joinToken),
      id,
      now,
    ),
  ]);
  const origin = new URL(request.url).origin;
  return Response.json(
    { name, gmLink: `${origin}/#gm=${gmToken}`, joinLink: `${origin}/#join=${joinToken}` },
    { status: 201 },
  );
}

type Caller = { kind: "gm" | "join"; name: string } | { kind: "edit"; name: string; characterId: string };

// Looks up the token header. Returns who is calling, or the rejecting
// response: 401 for a missing or unknown token.
async function identify(request: Request, env: Env): Promise<Caller | Response> {
  const token = request.headers.get("x-link-token");
  if (!token) return error(401, "Missing link token");
  const hash = await hashToken(token);
  const link = await env.DB.prepare(
    "SELECT link.kind AS kind, campaign.name AS name FROM link JOIN campaign ON campaign.id = link.campaign_id WHERE link.token_hash = ?",
  )
    .bind(hash)
    .first<{ kind: "gm" | "join"; name: string }>();
  if (link) return link;
  const character = await env.DB.prepare(
    "SELECT character.id AS characterId, campaign.name AS name FROM character JOIN campaign ON campaign.id = character.campaign_id WHERE character.edit_token_hash = ?",
  )
    .bind(hash)
    .first<{ characterId: string; name: string }>();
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

async function joinCampaign(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "join");
  if (caller instanceof Response) return caller;
  const token = newToken();
  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO character (id, campaign_id, edit_token_hash, sheet, schema_version, rev, created_at, updated_at) " +
      "SELECT ?, link.campaign_id, ?, '{}', NULL, 1, ?, ? FROM link WHERE link.token_hash = ?",
  )
    .bind(crypto.randomUUID(), await hashToken(token), now, now, await hashToken(request.headers.get("x-link-token") ?? ""))
    .run();
  return Response.json({ editLink: `${new URL(request.url).origin}/#edit=${token}` }, { status: 201 });
}

async function loadCharacter(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "edit");
  if (caller instanceof Response) return caller;
  const row = await env.DB.prepare("SELECT sheet, rev FROM character WHERE id = ?")
    .bind(caller.characterId)
    .first<{ sheet: string; rev: number }>();
  if (!row) return error(404, "Not found");
  return Response.json({ sheet: JSON.parse(row.sheet), rev: row.rev });
}

// Body: {sheet, baseRev} saves only if baseRev is still the current revision
// (409 with the current rev otherwise); {sheet, overwrite: true} saves on top
// of whatever is current. One of the two is required.
async function saveCharacter(request: Request, env: Env): Promise<Response> {
  const caller = await authorise(request, env, "edit");
  if (caller instanceof Response) return caller;
  const text = await request.text();
  if (text.length > MAX_SHEET_CHARS) return error(413, "Sheet too large");
  let body: { sheet?: unknown; baseRev?: unknown; overwrite?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return error(400, "Body must be JSON");
  }
  const { sheet, baseRev, overwrite } = body;
  if (typeof sheet !== "object" || sheet === null || Array.isArray(sheet)) return error(400, "sheet must be an object");
  if (overwrite !== true && !Number.isInteger(baseRev)) return error(400, "baseRev (integer) or overwrite: true is required");
  const version = (sheet as { _v?: unknown })._v;
  // One atomic statement: the revision check and the write cannot be split by another save.
  const row = await env.DB.prepare(
    "UPDATE character SET sheet = ?, schema_version = ?, rev = rev + 1, updated_at = ? WHERE id = ? AND (? = 1 OR rev = ?) RETURNING rev",
  )
    .bind(
      JSON.stringify(sheet),
      Number.isInteger(version) ? version : null,
      Date.now(),
      caller.characterId,
      overwrite === true ? 1 : 0,
      overwrite === true ? 0 : baseRev,
    )
    .first<{ rev: number }>();
  if (row) return Response.json({ rev: row.rev });
  const current = await env.DB.prepare("SELECT rev FROM character WHERE id = ?")
    .bind(caller.characterId)
    .first<{ rev: number }>();
  if (!current) return error(404, "Not found");
  return Response.json({ error: "Character changed since it was loaded", rev: current.rev }, { status: 409 });
}

function servePage(): Response {
  return new HTMLRewriter()
    .on("body", {
      element(body) {
        body.append(HOST_SCRIPT, { html: true });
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
    if (pathname === "/" && request.method === "GET") return servePage();
    if (pathname === "/api/campaigns" && request.method === "POST") return createCampaign(request, env);
    if (request.method === "GET" && (pathname === "/api/campaign" || pathname === "/api/join")) {
      const result = await authorise(request, env, pathname === "/api/campaign" ? "gm" : "join");
      return result instanceof Response ? result : Response.json({ name: result.name });
    }
    if (pathname === "/api/join" && request.method === "POST") return joinCampaign(request, env);
    if (pathname === "/api/character" && request.method === "GET") return loadCharacter(request, env);
    if (pathname === "/api/character" && request.method === "PUT") return saveCharacter(request, env);
    return error(404, "Not found");
  },
} satisfies ExportedHandler<Env>;
