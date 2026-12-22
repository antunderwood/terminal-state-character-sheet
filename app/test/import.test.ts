import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const ORIGIN = "https://terminal-state.test";
const tokenOf = (link: string) => new URL(link).hash.replace(/^#[a-z]+=/, "");

async function api(method: string, path: string, token?: string, body?: unknown, raw?: string) {
  return exports.default.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { ...(token ? { "x-link-token": token } : {}), "content-type": "application/json" },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
}

async function newCampaign() {
  const body = (await (await api("POST", "/api/campaigns", undefined, { name: "Neon Rain" })).json()) as {
    gmLink: string;
    joinLink: string;
  };
  return { gm: tokenOf(body.gmLink), join: tokenOf(body.joinLink) };
}

// A file as the standalone sheet's "Save to file" writes it.
const saved = {
  _v: 1,
  name: "Vex",
  co: "Hacker",
  pr: "Decoder",
  ht: "Human",
  ss: "Corp",
  hp: "4",
  hpt0: true,
  rs: "3",
  fw: "2",
  rep: "2",
  cred: "Rich",
  _sketch: "data:image/png;base64,AAAA",
  _ov: ["hp"],
  _b: { a: 1, at: { tech: 2 }, au: [], s: 3 },
};
// A file saved before the schema version existed.
const unversioned = { name: "Old Timer", co: "Fixer", hp: "5", hpt0: true, hpt1: true };

const load = async (path: string, token: string) => {
  const { sheet, rev } = (await (await api("GET", path, token)).json()) as { sheet: unknown; rev: number };
  return { sheet, rev };
};
const roster = async (gm: string) =>
  ((await (await api("GET", "/api/roster", gm)).json()) as { characters: Record<string, unknown>[] }).characters;

describe("a Player importing a sheet file from the Join flow", () => {
  it("makes it their character, unchanged, with Roster values computed", async () => {
    const c = await newCampaign();
    const res = await api("POST", "/api/join", c.join, { sheet: saved });
    expect(res.status).toBe(201);
    const edit = tokenOf(((await res.json()) as { editLink: string }).editLink);
    expect(await load("/api/character", edit)).toEqual({ sheet: saved, rev: 1 });
    expect(await roster(c.gm)).toMatchObject([
      { name: "Vex", concept: "Hacker", profession: "Decoder", health: 3, resolve: 3, firewall: 2, rep: 2, cred: "Rich" },
    ]);
  });

  it("accepts a file saved before the schema version existed", async () => {
    const c = await newCampaign();
    const res = await api("POST", "/api/join", c.join, { sheet: unversioned });
    expect(res.status).toBe(201);
    const edit = tokenOf(((await res.json()) as { editLink: string }).editLink);
    expect(((await (await api("GET", "/api/character", edit)).json()) as { sheet: unknown }).sheet).toEqual(unversioned);
    expect(await roster(c.gm)).toMatchObject([{ name: "Old Timer", health: 3 }]);
  });

  it("still makes a blank character when no body is sent", async () => {
    const c = await newCampaign();
    const res = await api("POST", "/api/join", c.join);
    expect(res.status).toBe(201);
    const edit = tokenOf(((await res.json()) as { editLink: string }).editLink);
    expect(await load("/api/character", edit)).toEqual({ sheet: {}, rev: 1 });
  });

  it("rejects a bad file without creating a character", async () => {
    const c = await newCampaign();
    for (const sheet of ["text", 5, null, [1, 2]]) {
      expect((await api("POST", "/api/join", c.join, { sheet })).status).toBe(400);
    }
    expect((await api("POST", "/api/join", c.join, undefined, "not json")).status).toBe(400);
    const big = JSON.stringify({ sheet: { name: "x".repeat(1_000_001) } });
    expect((await api("POST", "/api/join", c.join, undefined, big)).status).toBe(413);
    expect(await roster(c.gm)).toEqual([]);
  });
});

describe("the GM importing a sheet file as a new character", () => {
  it("adds it to the Campaign with its Edit link and Roster values", async () => {
    const c = await newCampaign();
    const res = await api("POST", "/api/roster/characters", c.gm, { sheet: saved });
    expect(res.status).toBe(201);
    const { id, editLink } = (await res.json()) as { id: string; editLink: string };
    expect(await (await api("GET", `/api/roster/characters/${id}`, c.gm)).json()).toEqual({ sheet: saved, rev: 1 });
    expect(await load("/api/character", tokenOf(editLink))).toEqual({ sheet: saved, rev: 1 });
    expect(await roster(c.gm)).toMatchObject([{ id, name: "Vex", health: 3, cred: "Rich" }]);
  });

  it("accepts an unversioned file and rejects a bad one", async () => {
    const c = await newCampaign();
    expect((await api("POST", "/api/roster/characters", c.gm, { sheet: unversioned })).status).toBe(201);
    expect((await api("POST", "/api/roster/characters", c.gm, { sheet: "x" })).status).toBe(400);
    expect((await api("POST", "/api/roster/characters", c.gm, undefined, "{")).status).toBe(400);
    expect(await roster(c.gm)).toHaveLength(1);
  });

  it("only works with a GM link", async () => {
    const c = await newCampaign();
    expect((await api("POST", "/api/roster/characters", c.join, { sheet: saved })).status).toBe(403);
  });
});

describe("export and import round trip", () => {
  it("what a player exports (their sheet) imports as an identical character elsewhere", async () => {
    const a = await newCampaign();
    const b = await newCampaign();
    const { editLink } = (await (await api("POST", "/api/join", a.join, { sheet: saved })).json()) as { editLink: string };
    const exported = (await (await api("GET", "/api/character", tokenOf(editLink))).json()) as { sheet: object; rev: number };
    // The file is the sheet alone: no revision, id, token or other app internals.
    expect(Object.keys(exported.sheet).sort()).toEqual(Object.keys(saved).sort());
    const file = JSON.stringify(exported.sheet);
    const res = await api("POST", "/api/roster/characters", b.gm, { sheet: JSON.parse(file) });
    const { id } = (await res.json()) as { id: string };
    expect(await (await api("GET", `/api/roster/characters/${id}`, b.gm)).json()).toEqual({ sheet: saved, rev: 1 });
  });
});
