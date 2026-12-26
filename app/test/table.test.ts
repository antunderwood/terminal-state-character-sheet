import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { setRandomSource } from "../src/rolls";
import { GROUP_POINTS } from "../src/test-points";

const ORIGIN = "https://terminal-state.test";
const tokenOf = (link: string) => new URL(link).hash.replace(/^#[a-z]+=/, "");

const api = (method: string, path: string, token?: string, body?: object) =>
  exports.default.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { ...(token ? { "x-link-token": token } : {}), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

type Table = {
  edge: number;
  sessionAt: number | null;
  meters: { surveillance: number; survival: number } | null;
  characters: { id: string; name: string; health: number; healthMax: number; style: number; conditions: string[] }[];
  rolls: { roller: string; label: string; request: { pressure?: object }; result: { dice: { size: number }[] } }[];
};
const read = async (gm: string) => (await (await api("GET", "/api/table", gm)).json()) as Table;
const change = async (gm: string, body: object) => (await (await api("PATCH", "/api/table", gm, body)).json()) as Table;

async function newCampaign() {
  const made = (await (await api("POST", "/api/campaigns", undefined, { name: "Neon Rain" })).json()) as { gmLink: string; joinLink: string };
  return { gm: tokenOf(made.gmLink), join: tokenOf(made.joinLink) };
}
async function newCharacter(gm: string, sheet: object) {
  const made = (await (await api("POST", "/api/roster/characters", gm, { sheet })).json()) as { id: string; editLink: string };
  return { id: made.id, edit: tokenOf(made.editLink) };
}
const roll = (token: string, more: object = {}) => api("POST", "/api/rolls", token, { label: "STEALTH", dice: [10, 8], modifier: 0, attribute: "flex", ...more });
afterEach(() => setRandomSource(null));

describe("the Referee's table", () => {
  it("shows each character's state and the rolls", async () => {
    const { gm } = await newCampaign();
    const vex = await newCharacter(gm, { _v: 1, name: "Vex", hp: "5", hpt0: true, st0: true, st1: true, st2: false, flexc: true, coolc: true, bodyc: false });
    await newCharacter(gm, {});
    expect((await roll(vex.edit)).status).toBe(201);
    const table = await read(gm);
    expect(table.characters[0]).toMatchObject({ name: "Vex", health: 4, healthMax: 5, style: 2, conditions: ["flex", "cool"] });
    expect(table.characters[1]).toMatchObject({ name: null, health: null, healthMax: null, style: 0, conditions: [] });
    expect(table.rolls.map((r) => [r.roller, r.label])).toEqual([["Vex", "STEALTH"]]);
    expect(table).toMatchObject({ edge: 0, sessionAt: null, meters: null });
  });

  it("is for the Referee link alone, and only for its own Campaign", async () => {
    const a = await newCampaign(), b = await newCampaign();
    const vex = await newCharacter(a.gm, { name: "Vex" });
    for (const token of [a.join, vex.edit]) {
      expect((await api("GET", "/api/table", token)).status).toBe(403);
      expect((await api("PATCH", "/api/table", token, { edge: 1 })).status).toBe(403);
      expect((await api("POST", "/api/table/session", token)).status).toBe(403);
    }
    expect((await api("GET", "/api/table")).status).toBe(401);
    await roll(vex.edit, { styleSpent: 2 });
    expect(await read(b.gm)).toMatchObject({ edge: 0, characters: [], rolls: [] });
    // What players can read says nothing of Edge or the meters.
    await change(a.gm, { meters: true, survival: 2 });
    for (const path of ["/api/character", "/api/rolls"]) expect(await (await api("GET", path, vex.edit)).text()).not.toMatch(/edge|surviv/i);
  });
});

describe("Edge", () => {
  it("goes up by the Style characters spend, not by the Referee's own rolls", async () => {
    const { gm } = await newCampaign();
    const vex = await newCharacter(gm, { name: "Vex" });
    await roll(vex.edit, { styleSpent: 2 });
    await roll(vex.edit);
    await roll(gm, { characterId: vex.id, styleSpent: 1 });
    await roll(gm, { styleSpent: 3 });
    expect((await read(gm)).edge).toBe(3);
    await api("DELETE", "/api/rolls", gm);
    expect((await read(gm)).edge).toBe(3);
  });

  it("is changed by hand, never below 0", async () => {
    const { gm } = await newCampaign();
    expect((await change(gm, { edge: 2 })).edge).toBe(2);
    expect((await change(gm, { edge: -1 })).edge).toBe(1);
    expect((await change(gm, { edge: -5 })).edge).toBe(0);
    for (const body of [{ edge: 1.5 }, { edge: "1" }, { survival: 1000 }, { meters: 1 }]) expect((await api("PATCH", "/api/table", gm, body)).status).toBe(400);
  });

  it("starts again with the session, and so do the rolls shown", async () => {
    const { gm } = await newCampaign();
    const vex = await newCharacter(gm, { name: "Vex" });
    await roll(vex.edit, { styleSpent: 1 });
    await new Promise((r) => setTimeout(r, 5));
    await api("POST", "/api/table/session", gm);
    const table = await read(gm);
    expect(table).toMatchObject({ edge: 0, rolls: [] });
    expect(Math.abs(Date.now() - table.sessionAt!)).toBeLessThan(60_000);
    expect(((await (await api("GET", "/api/rolls", gm)).json()) as Table).rolls).toHaveLength(1);
  });
});

describe("Game Meters in a group", () => {
  it("do nothing until the Referee uses them, then take Steps off characters' rolls from level 3", async () => {
    const { gm } = await newCampaign();
    const vex = await newCharacter(gm, { name: "Vex" });
    await change(gm, { survival: 4 });
    const sizes = async (token: string, more: object = {}) => ((await (await roll(token, more)).json()) as Table["rolls"][0]).result.dice.map((d) => d.size);
    expect(await sizes(vex.edit)).toEqual([10, 8]);
    expect((await change(gm, { meters: true })).meters).toEqual({ surveillance: 0, survival: 4 });
    expect(await sizes(vex.edit)).toEqual([10]); // 2 Steps: the D8 goes to D6, then away
    expect(await sizes(gm, { characterId: vex.id })).toEqual([10]);
    expect(await sizes(vex.edit, { attribute: "cool" })).toEqual([10, 8]);
    expect(await sizes(gm)).toEqual([10, 8]);
    expect((await change(gm, { survival: 50 })).meters!.survival).toBe(12);
    expect((await change(gm, { meters: false })).meters).toBeNull();
  });
});

describe("group test points", () => {
  it.each(GROUP_POINTS)("$name", async ({ steps }) => {
    const { gm } = await newCampaign();
    const links: Record<string, string> = { gm };
    let added = 0;
    for (const [who, method, path, body] of steps) {
      const res = await api(method, path, links[who], body);
      expect([path, res.ok]).toEqual([path, true]);
      const made = (await res.json()) as { editLink?: string };
      if (made.editLink) links[added++] = tokenOf(made.editLink);
    }
    const table = await read(gm);
    expect(table).toMatchObject({ edge: 3, characters: [{ name: "Vex" }, { name: "Juno", conditions: ["body"] }, { name: "Moth", resolve: 0 }] });
    expect(table.rolls).toHaveLength(4);
  });

  it("are on the start page only where TEST_POINTS is on", async () => {
    expect(await (await api("GET", "/")).text()).not.toContain("window.TSGroupPoints=");
  });
});
