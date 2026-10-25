import sheet from "../../terminal-state-character-sheet.html";
import { HOST_SCRIPT } from "./host-script";

const MAX_BODY_CHARS = 4096;
const MAX_NAME_CHARS = 100;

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

// Looks up the token header. Returns the Campaign name, or the rejecting
// response: 401 for a missing or unknown token, 403 for the wrong kind.
async function authorise(request: Request, env: Env, kind: "gm" | "join"): Promise<{ name: string } | Response> {
  const token = request.headers.get("x-link-token");
  if (!token) return error(401, "Missing link token");
  const row = await env.DB.prepare(
    "SELECT link.kind AS kind, campaign.name AS name FROM link JOIN campaign ON campaign.id = link.campaign_id WHERE link.token_hash = ?",
  )
    .bind(await hashToken(token))
    .first<{ kind: string; name: string }>();
  if (!row) return error(401, "Unknown link token");
  if (row.kind !== kind) return error(403, "This link cannot do that");
  return { name: row.name };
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
      return result instanceof Response ? result : Response.json(result);
    }
    return error(404, "Not found");
  },
} satisfies ExportedHandler<Env>;
