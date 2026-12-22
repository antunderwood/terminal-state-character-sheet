import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const ORIGIN = "https://terminal-state.test";
const tokenOf = (link: string) => new URL(link).hash.replace(/^#[a-z]+=/, "");

// A save body that states neither baseRev nor overwrite is sent as an overwrite,
// so tests that are not about conflicts stay short.
async function api(method: string, path: string, token?: string, body?: object) {
  if (method === "PUT" && body && !("baseRev" in body) && !("overwrite" in body)) body = { ...body, overwrite: true };
  return exports.default.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { ...(token ? { "x-link-token": token } : {}), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function newCampaign() {
  const body = (await (await api("POST", "/api/campaigns", undefined, { name: "Neon Rain" })).json()) as {
    gmLink: string;
    joinLink: string;
  };
  return { gm: tokenOf(body.gmLink), join: tokenOf(body.joinLink) };
}

async function join(joinToken: string) {
  const { editLink } = (await (await api("POST", "/api/join", joinToken)).json()) as { editLink: string };
  return tokenOf(editLink);
}

type Row = Record<string, unknown> & { id: string };
const roster = async (gm: string) =>
  ((await (await api("GET", "/api/roster", gm)).json()) as { characters: Row[] }).characters;

// Field names and damage track toggle keys as the sheet's collect() writes them.
const vex = {
  _v: 1,
  name: "Vex",
  co: "Hacker",
  pr: "Black Hat",
  ht: "Human",
  ss: "Citizen",
  hp: "5",
  hpt0: true,
  hpt1: true,
  hpt2: false,
  rs: "4",
  rst0: true,
  fw: "3",
  fwt0: true,
  fwt1: true,
  fwt2: true,
  fwt3: true,
  rep: "6",
  cred: "D8",
};

describe("Roster summary rows", () => {
  it("lists every character of the Campaign with values worked out from the saved sheet", async () => {
    const { gm, join: j } = await newCampaign();
    const a = await join(j);
    await api("PUT", "/api/character", a, { sheet: vex });
    const rows = await roster(gm);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "Vex",
      concept: "Hacker",
      profession: "Black Hat",
      humanityType: "Human",
      socialStatus: "Citizen",
      health: 3,
      resolve: 3,
      firewall: 0,
      rep: 6,
      cred: "D8",
    });
    expect(typeof rows[0].updatedAt).toBe("number");
  });

  it("shows a blank character with empty values", async () => {
    const { gm, join: j } = await newCampaign();
    await join(j);
    const [row] = await roster(gm);
    expect(row).toMatchObject({
      name: null,
      concept: null,
      health: null,
      resolve: null,
      firewall: null,
      rep: null,
      cred: null,
    });
  });

  it("ignores ticks beyond the maximum and never goes below zero", async () => {
    const { gm, join: j } = await newCampaign();
    const a = await join(j);
    await api("PUT", "/api/character", a, { sheet: { hp: "2", hpt0: true, hpt1: true, hpt5: true } });
    expect((await roster(gm))[0].health).toBe(0);
  });

  it("updates after a save without opening the sheet, and keeps one row per character", async () => {
    const { gm, join: j } = await newCampaign();
    const a = await join(j);
    await join(j);
    await api("PUT", "/api/character", a, { sheet: vex });
    await api("PUT", "/api/character", a, { sheet: { ...vex, name: "Vex II", hpt2: true, rep: "7" } });
    const rows = await roster(gm);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.name === "Vex II")).toMatchObject({ health: 2, rep: 7 });
  });

  it("holds only this Campaign's characters and only for the GM", async () => {
    const one = await newCampaign();
    const two = await newCampaign();
    await join(one.join);
    await join(one.join);
    await join(two.join);
    expect(await roster(one.gm)).toHaveLength(2);
    expect(await roster(two.gm)).toHaveLength(1);
    expect((await api("GET", "/api/roster", one.join)).status).toBe(403);
    expect((await api("GET", "/api/roster", await join(one.join))).status).toBe(403);
    expect((await api("GET", "/api/roster")).status).toBe(401);
  });
});

describe("GM editing", () => {
  it("adds a blank character and returns its Edit link once, which then works", async () => {
    const { gm } = await newCampaign();
    const res = await api("POST", "/api/roster/characters", gm);
    expect(res.status).toBe(201);
    const { id, editLink } = (await res.json()) as { id: string; editLink: string };
    expect(editLink).toMatch(new RegExp(`^${ORIGIN}/#edit=[A-Za-z0-9_-]{22}$`));
    expect((await roster(gm)).map((r) => r.id)).toEqual([id]);
    const own = await api("GET", "/api/character", tokenOf(editLink));
    expect(await own.json()).toEqual({ sheet: {}, rev: 1, id: expect.any(String), campaign: expect.any(Object) });
  });

  it("opens, edits and saves any character of its Campaign, and the Roster follows", async () => {
    const { gm, join: j } = await newCampaign();
    const player = await join(j);
    await api("PUT", "/api/character", player, { sheet: vex });
    const [{ id }] = await roster(gm);
    const opened = await api("GET", `/api/roster/characters/${id}`, gm);
    expect(await opened.json()).toEqual({ sheet: vex, rev: 2 });
    const saved = await api("PUT", `/api/roster/characters/${id}`, gm, {
      sheet: { ...vex, name: "Vex (GM)", hpt2: true },
    });
    expect(await saved.json()).toEqual({ rev: 3 });
    expect((await roster(gm))[0]).toMatchObject({ name: "Vex (GM)", health: 2 });
    expect(await (await api("GET", "/api/character", player)).json()).toEqual({
      sheet: { ...vex, name: "Vex (GM)", hpt2: true },
      rev: 3,
      id: expect.any(String),
      campaign: expect.any(Object),
    });
  });

  it("rejects a GM token from another Campaign, and tokens that are not GM tokens", async () => {
    const one = await newCampaign();
    const two = await newCampaign();
    const player = await join(one.join);
    await api("PUT", "/api/character", player, { sheet: vex });
    const [{ id }] = await roster(one.gm);
    expect((await api("GET", `/api/roster/characters/${id}`, two.gm)).status).toBe(404);
    expect((await api("PUT", `/api/roster/characters/${id}`, two.gm, { sheet: { name: "Hijack" } })).status).toBe(404);
    for (const t of [one.join, player]) {
      expect((await api("GET", `/api/roster/characters/${id}`, t)).status).toBe(403);
      expect((await api("PUT", `/api/roster/characters/${id}`, t, { sheet: {} })).status).toBe(403);
      expect((await api("POST", "/api/roster/characters", t)).status).toBe(403);
    }
    expect((await api("GET", `/api/roster/characters/${id}`)).status).toBe(401);
    expect(await (await api("GET", "/api/character", player)).json()).toEqual({ sheet: vex, rev: 2, id: expect.any(String), campaign: expect.any(Object) });
    expect(await roster(two.gm)).toHaveLength(0);
  });

  it("honours the revision contract: a stale GM save is a 409 and writes nothing, overwrite wins", async () => {
    const { gm, join: j } = await newCampaign();
    const player = await join(j);
    const [{ id }] = await roster(gm);
    const path = `/api/roster/characters/${id}`;
    await api("PUT", "/api/character", player, { sheet: { name: "Player edit" }, baseRev: 1 });
    const stale = await api("PUT", path, gm, { sheet: { name: "GM edit" }, baseRev: 1 });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ rev: 2 });
    expect((await roster(gm))[0].name).toBe("Player edit");
    expect((await api("PUT", path, gm, { sheet: { name: "GM edit" } , baseRev: 2 })).status).toBe(200);
    expect((await roster(gm))[0].name).toBe("GM edit");
    expect((await api("PUT", path, gm, { sheet: { name: "Forced" }, baseRev: 1 })).status).toBe(409);
    expect((await api("PUT", path, gm, { sheet: { name: "Forced" }, overwrite: true })).status).toBe(200);
    expect((await roster(gm))[0].name).toBe("Forced");
  });

  it("rejects a body that is not a sheet object", async () => {
    const { gm, join: j } = await newCampaign();
    await join(j);
    const [{ id }] = await roster(gm);
    expect((await api("PUT", `/api/roster/characters/${id}`, gm, { sheet: [] })).status).toBe(400);
  });
});
