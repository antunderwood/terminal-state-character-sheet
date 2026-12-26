import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { cookieFor } from "./referee";

const ORIGIN = "https://terminal-state.test";

async function createCampaign(name = "Neon Rain", email = "referee@example.com") {
  const res = await exports.default.fetch(`${ORIGIN}/api/campaigns`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: await cookieFor(email) },
    body: JSON.stringify({ name }),
  });
  return { res, body: (await res.json()) as { name: string; gmLink: string; joinLink: string } };
}

const tokenOf = (link: string) => new URL(link).hash.replace(/^#[a-z]+=/, "");

describe("creating a Campaign", () => {
  it("returns its name, a GM link and a Join link carrying the tokens in the fragment", async () => {
    const { res, body } = await createCampaign("Neon Rain");
    expect(res.status).toBe(201);
    expect(body.name).toBe("Neon Rain");
    expect(body.gmLink).toMatch(new RegExp(`^${ORIGIN}/#gm=[A-Za-z0-9_-]{22}$`));
    expect(body.joinLink).toMatch(new RegExp(`^${ORIGIN}/#join=[A-Za-z0-9_-]{22}$`));
  });

  it("rejects a missing or blank name", async () => {
    expect((await createCampaign("   ")).res.status).toBe(400);
    const res = await exports.default.fetch(`${ORIGIN}/api/campaigns`, { method: "POST", headers: { cookie: await cookieFor("referee@example.com") }, body: "{}" });
    expect(res.status).toBe(400);
  });
});

describe("link tokens", () => {
  it("are random per Campaign and per link", async () => {
    const a = (await createCampaign()).body;
    const b = (await createCampaign()).body;
    const tokens = [a.gmLink, a.joinLink, b.gmLink, b.joinLink].map(tokenOf);
    expect(new Set(tokens).size).toBe(4);
  });

  it("are stored only as hashes", async () => {
    const { body } = await createCampaign();
    const stored = await env.DB.prepare("SELECT token_hash FROM link").all<{ token_hash: string }>();
    const hashes = stored.results.map((r) => r.token_hash);
    for (const link of [body.gmLink, body.joinLink]) {
      const token = tokenOf(link);
      expect(hashes).not.toContain(token);
      expect(hashes).toContain(await sha256Hex(token));
    }
  });
});

const sha256Hex = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

const get = (path: string, token?: string) =>
  exports.default.fetch(`${ORIGIN}${path}`, { headers: token ? { "x-link-token": token } : {} });

describe("using a link", () => {
  it("the GM link opens the Campaign", async () => {
    const { body } = await createCampaign("Neon Rain");
    const res = await get("/api/campaign", tokenOf(body.gmLink));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: expect.any(String), name: "Neon Rain", partyView: false, joinLink: body.joinLink });
  });

  it("the Join link shows the Campaign name on the join endpoint", async () => {
    const { body } = await createCampaign("Neon Rain");
    const res = await get("/api/join", tokenOf(body.joinLink));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: expect.any(String), name: "Neon Rain", partyView: false });
  });

  it("rejects a missing or unknown token with 401", async () => {
    await createCampaign();
    expect((await get("/api/campaign")).status).toBe(401);
    expect((await get("/api/campaign", "AAAAAAAAAAAAAAAAAAAAAA")).status).toBe(401);
    expect((await get("/api/join", "not-a-token")).status).toBe(401);
  });

  it("rejects a token of the wrong kind with 403", async () => {
    const { body } = await createCampaign();
    expect((await get("/api/campaign", tokenOf(body.joinLink))).status).toBe(403);
    expect((await get("/api/join", tokenOf(body.gmLink))).status).toBe(403);
  });

  it("does not accept the token in the URL", async () => {
    const { body } = await createCampaign();
    const res = await exports.default.fetch(`${ORIGIN}/api/campaign?token=${tokenOf(body.gmLink)}`);
    expect(res.status).toBe(401);
  });
});

describe("the served page", () => {
  it("is the sheet with the host script injected before the closing body tag", async () => {
    const res = await exports.default.fetch(`${ORIGIN}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    const html = await res.text();
    expect(html).toContain("window.TSHost");
    expect(html).toContain("window.TSSheet");
    expect(html.indexOf("window.TSHost")).toBeGreaterThan(html.indexOf("window.TSSheet"));
    expect(html.indexOf("window.TSHost")).toBeLessThan(html.lastIndexOf("</body>"));
  });

  it("differs from the standalone sheet file, which has no host script", async () => {
    const standalone = (await import("../../terminal-state-character-sheet.html")).default;
    expect(standalone).not.toContain("TSHost");
    const served = await (await exports.default.fetch(`${ORIGIN}/`)).text();
    expect(served).toContain(standalone.slice(0, 200));
  });
});
