import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const ORIGIN = "https://terminal-state.test";
const tokenOf = (link: string) => new URL(link).hash.replace(/^#[a-z]+=/, "");

async function api(method: string, path: string, token?: string, body?: unknown) {
  return exports.default.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { ...(token ? { "x-link-token": token } : {}), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function newCampaign(name = "Neon Rain") {
  const body = (await (await api("POST", "/api/campaigns", undefined, { name })).json()) as {
    gmLink: string;
    joinLink: string;
  };
  return { gm: tokenOf(body.gmLink), join: tokenOf(body.joinLink) };
}

// Joins and returns the Edit token.
async function join(joinToken: string) {
  const res = await api("POST", "/api/join", joinToken);
  expect(res.status).toBe(201);
  const { editLink } = (await res.json()) as { editLink: string };
  expect(editLink).toMatch(new RegExp(`^${ORIGIN}/#edit=[A-Za-z0-9_-]{22}$`));
  return tokenOf(editLink);
}

// The stored sheet and revision; what else the response says is checked in join-link.test.ts.
const load = async (token: string) => {
  const { sheet, rev } = (await (await api("GET", "/api/character", token)).json()) as { sheet: unknown; rev: number };
  return { sheet, rev };
};

const sheetA = { _v: 1, nm: "Vex", _b: { step: 3 }, text: "Zoë /\u{1F680}" };
const sheetB = { _v: 1, nm: "Juno" };

describe("joining a Campaign", () => {
  it("creates a blank character and returns its Edit link", async () => {
    const { join: j } = await newCampaign();
    const edit = await join(j);
    expect(await load(edit)).toEqual({ sheet: {}, rev: 1 });
  });

  it("gives each join a different Edit link", async () => {
    const { join: j } = await newCampaign();
    expect(await join(j)).not.toBe(await join(j));
  });

  it("needs a valid Join token", async () => {
    const { gm } = await newCampaign();
    expect((await api("POST", "/api/join")).status).toBe(401);
    expect((await api("POST", "/api/join", "AAAAAAAAAAAAAAAAAAAAAA")).status).toBe(401);
    expect((await api("POST", "/api/join", gm)).status).toBe(403);
  });

  it("stores the Edit token only as a hash", async () => {
    const { join: j } = await newCampaign();
    const edit = await join(j);
    const rows = await env.DB.prepare("SELECT * FROM character").all();
    expect(JSON.stringify(rows.results)).not.toContain(edit);
  });
});

describe("saving and reopening", () => {
  it("returns what was saved, with an increasing revision", async () => {
    const { join: j } = await newCampaign();
    const edit = await join(j);
    const first = await api("PUT", "/api/character", edit, { sheet: sheetA, baseRev: 1 });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ rev: 2 });
    const second = await api("PUT", "/api/character", edit, { sheet: { ...sheetA, nm: "Vex II" }, baseRev: 2 });
    expect(await second.json()).toEqual({ rev: 3 });
    expect(await load(edit)).toEqual({ sheet: { ...sheetA, nm: "Vex II" }, rev: 3 });
  });

  it("records the schema version from the sheet and stores the sheet as text", async () => {
    const { join: j } = await newCampaign();
    const edit = await join(j);
    await api("PUT", "/api/character", edit, { sheet: { ...sheetA, _v: 7 }, baseRev: 1 });
    const row = await env.DB.prepare(
      "SELECT schema_version AS v, typeof(sheet) AS t FROM character WHERE schema_version = 7",
    ).first();
    expect(row).toEqual({ v: 7, t: "text" });
  });

  it("rejects a body that is not a sheet object, and an oversized sheet", async () => {
    const { join: j } = await newCampaign();
    const edit = await join(j);
    expect((await api("PUT", "/api/character", edit, { sheet: "x", baseRev: 1 })).status).toBe(400);
    expect((await api("PUT", "/api/character", edit, { baseRev: 1 })).status).toBe(400);
    expect((await api("PUT", "/api/character", edit, { sheet: { big: "x".repeat(1_100_000) }, baseRev: 1 })).status).toBe(413);
    expect(await load(edit)).toEqual({ sheet: {}, rev: 1 });
  });
});

describe("isolation", () => {
  it("an Edit link reaches its own character only", async () => {
    const { join: j } = await newCampaign();
    const a = await join(j);
    const b = await join(j);
    await api("PUT", "/api/character", a, { sheet: sheetA, baseRev: 1 });
    await api("PUT", "/api/character", b, { sheet: sheetB, baseRev: 1 });
    expect(await load(a)).toEqual({ sheet: sheetA, rev: 2 });
    expect(await load(b)).toEqual({ sheet: sheetB, rev: 2 });
  });

  it("GM and Join tokens cannot read or write a character, and Edit tokens cannot use Campaign endpoints", async () => {
    const { gm, join: j } = await newCampaign();
    const edit = await join(j);
    await api("PUT", "/api/character", edit, { sheet: sheetA, baseRev: 1 });
    for (const t of [gm, j]) {
      expect((await api("GET", "/api/character", t)).status).toBe(403);
      expect((await api("PUT", "/api/character", t, { sheet: sheetB, baseRev: 2 })).status).toBe(403);
    }
    expect((await api("GET", "/api/campaign", edit)).status).toBe(403);
    expect((await api("POST", "/api/join", edit)).status).toBe(403);
    expect(await load(edit)).toEqual({ sheet: sheetA, rev: 2 });
  });

  it("rejects a missing or unknown token, and ignores a token in the URL", async () => {
    const { join: j } = await newCampaign();
    const edit = await join(j);
    expect((await api("GET", "/api/character")).status).toBe(401);
    expect((await api("PUT", "/api/character", "AAAAAAAAAAAAAAAAAAAAAA", { sheet: sheetA })).status).toBe(401);
    expect((await api("GET", `/api/character?token=${edit}`)).status).toBe(401);
  });
});

describe("save conflicts", () => {
  async function twoTabs() {
    const { join: j } = await newCampaign();
    const edit = await join(j);
    const first = (await (await api("PUT", "/api/character", edit, { sheet: sheetA, baseRev: 1 })).json()) as { rev: number };
    return { edit, rev: first.rev };
  }

  it("accepts a save based on the current revision and returns the new one", async () => {
    const { edit, rev } = await twoTabs();
    expect(rev).toBe(2);
    const res = await api("PUT", "/api/character", edit, { sheet: sheetB, baseRev: 2 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rev: 3 });
  });

  it("rejects a stale save with 409 and the current revision, and writes nothing", async () => {
    const { edit } = await twoTabs();
    await api("PUT", "/api/character", edit, { sheet: sheetB, baseRev: 2 });
    const stale = await api("PUT", "/api/character", edit, { sheet: { _v: 1, nm: "Stale" }, baseRev: 2 });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: "Character changed since it was loaded", rev: 3 });
    expect(await load(edit)).toEqual({ sheet: sheetB, rev: 3 });
  });

  it("rejects a save that is based on a revision from the future", async () => {
    const { edit } = await twoTabs();
    expect((await api("PUT", "/api/character", edit, { sheet: sheetB, baseRev: 9 })).status).toBe(409);
    expect(await load(edit)).toEqual({ sheet: sheetA, rev: 2 });
  });

  it("overwrite saves on top of the newer revision and bumps it", async () => {
    const { edit } = await twoTabs();
    await api("PUT", "/api/character", edit, { sheet: sheetB, baseRev: 2 });
    const res = await api("PUT", "/api/character", edit, { sheet: { _v: 1, nm: "Mine" }, overwrite: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rev: 4 });
    expect(await load(edit)).toEqual({ sheet: { _v: 1, nm: "Mine" }, rev: 4 });
  });

  it("reload path: after a conflict the loaded revision is saveable", async () => {
    const { edit } = await twoTabs();
    await api("PUT", "/api/character", edit, { sheet: sheetB, baseRev: 2 });
    expect((await api("PUT", "/api/character", edit, { sheet: sheetA, baseRev: 2 })).status).toBe(409);
    const latest = (await load(edit)) as { rev: number };
    expect((await api("PUT", "/api/character", edit, { sheet: sheetA, baseRev: latest.rev })).status).toBe(200);
  });

  it("requires a base revision or an explicit overwrite", async () => {
    const { edit } = await twoTabs();
    expect((await api("PUT", "/api/character", edit, { sheet: sheetB })).status).toBe(400);
    expect((await api("PUT", "/api/character", edit, { sheet: sheetB, baseRev: "2" })).status).toBe(400);
    expect(await load(edit)).toEqual({ sheet: sheetA, rev: 2 });
  });
});
