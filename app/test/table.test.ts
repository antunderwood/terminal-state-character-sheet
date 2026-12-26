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

  it("gains the Style a character spends on a talent, and the player is not told the total", async () => {
    const { gm, join } = await newCampaign(), other = await newCampaign();
    const vex = await newCharacter(gm, { name: "Vex", st0: true });
    const spent = await api("POST", "/api/style", vex.edit, { style: 2 });
    expect([spent.status, await spent.text()]).toEqual([204, ""]);
    expect((await api("POST", "/api/style", gm, { style: 1, characterId: vex.id })).status).toBe(204);
    expect((await read(gm)).edge).toBe(3);
    for (const style of [0, 4, -1, 1.5, "1", undefined]) expect((await api("POST", "/api/style", vex.edit, { style })).status).toBe(400);
    expect((await api("POST", "/api/style", gm, { style: 1 })).status).toBe(404);
    expect((await api("POST", "/api/style", other.gm, { style: 1, characterId: vex.id })).status).toBe(404);
    expect((await api("POST", "/api/style", join, { style: 1 })).status).toBe(403);
    expect((await read(gm)).edge).toBe(3);
  });

  it("keeps the Referee's hidden roll from the players until it is shown", async () => {
    const { gm, join } = await newCampaign(), other = await newCampaign();
    const vex = await newCharacter(gm, { name: "Vex" });
    const log = async (token: string) => ((await (await api("GET", "/api/rolls", token)).json()) as { rolls: { label: string; npc: boolean; hidden: boolean }[] }).rolls.map((r) => [r.label, r.npc, r.hidden]);
    const made = (await (await api("POST", "/api/rolls", gm, { label: "Guard", dice: [8, 8], modifier: 0, hidden: true })).json()) as { id: string; npc: boolean; hidden: boolean };
    expect(made).toMatchObject({ npc: true, hidden: true });
    await roll(vex.edit);
    for (const token of [vex.edit, join]) {
      expect(await log(token)).toEqual([["STEALTH", false, false]]);
      expect((await api("POST", `/api/rolls/${made.id}/show`, token)).status).toBe(403);
    }
    expect(await log(gm)).toEqual([["STEALTH", false, false], ["Guard", true, true]]);
    expect((await read(gm)).rolls.map((r) => r.label)).toEqual(["STEALTH", "Guard"]);
    expect((await api("POST", `/api/rolls/${made.id}/show`, other.gm)).status).toBe(404);
    expect((await api("POST", `/api/rolls/${made.id}/show`, gm)).status).toBe(204);
    expect(await log(vex.edit)).toEqual([["STEALTH", false, false], ["Guard", true, false]]);
    expect((await roll(vex.edit, { hidden: true })).status).toBe(400);
    expect((await roll(gm, { hidden: true, characterId: vex.id })).status).toBe(400);
  });

  it("charges the Referee 2 Edge to roll again for an NPC, and nothing for a character", async () => {
    const { gm } = await newCampaign();
    const vex = await newCharacter(gm, { name: "Vex" });
    setRandomSource(() => 0.3);
    const push = async (more: object) => (await api("POST", `/api/rolls/${((await (await roll(gm, more)).json()) as { id: string }).id}/push`, gm)).status;
    await change(gm, { edge: 1 });
    expect(await push({})).toBe(409);
    expect((await read(gm)).edge).toBe(1);
    await change(gm, { edge: 2 });
    expect(await push({})).toBe(200);
    expect((await read(gm)).edge).toBe(1);
    expect(await push({ characterId: vex.id })).toBe(200);
    expect((await read(gm)).edge).toBe(1);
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

describe("encounter cards and Downtime Events", () => {
  type Card = Table & { card: { kind: string; card: string; name: string; text: string; surveillance: number; survival: number } | null };
  const draw = (token: string, body: object) => api("POST", "/api/table/encounter", token, body);

  it("draws a random card for 1 Edge, and none without it", async () => {
    const { gm, join } = await newCampaign();
    expect((await draw(gm, { place: "net" })).status).toBe(409);
    expect(((await read(gm)) as Card).card).toBeNull();
    await change(gm, { edge: 1 });
    const drawn = (await (await draw(gm, { place: "net" })).json()) as Card;
    expect(drawn).toMatchObject({ edge: 0, card: { kind: "encounter", card: expect.stringMatching(/♠$/) } });
    expect(((await read(gm)) as Card).card).toEqual(drawn.card); // still there after a reload
    expect((await draw(join, { place: "net" })).status).toBe(403);
    for (const body of [{}, { place: "toString" }, { place: "net", free: 1 }]) expect((await draw(gm, body)).status).toBe(400);
    expect(((await (await api("DELETE", "/api/table/card", gm)).json()) as Card).card).toBeNull();
  });

  it("does not repeat a card in a session, and moves the meters only when they are used", async () => {
    const { gm } = await newCampaign();
    setRandomSource(() => 0); // always the first card left
    const free = async () => ((await (await draw(gm, { place: "terminals", free: true })).json()) as Card);
    expect(await free()).toMatchObject({ edge: 0, card: { card: "2♣", surveillance: 1 }, meters: null });
    await change(gm, { meters: true });
    expect(await free()).toMatchObject({ card: { card: "3♣" }, meters: { surveillance: 0 } });
    await api("POST", "/api/table/session", gm);
    expect(await free()).toMatchObject({ card: { card: "2♣" }, meters: { surveillance: 1 } });
  });

  it("rolls a Downtime Event, which costs nothing", async () => {
    const { gm } = await newCampaign();
    setRandomSource(() => 0.99);
    expect(await (await api("POST", "/api/table/downtime", gm)).json()).toMatchObject({ edge: 0, card: { kind: "downtime", roll: 10, name: "Game Night" } });
  });
});

describe("the end of a session", () => {
  const sheetOf = async (edit: string) => ((await (await api("GET", "/api/character", edit)).json()) as { sheet: Record<string, unknown> }).sheet;

  it("puts AP and Rep on every sheet, once, and empties Edge", async () => {
    const { gm } = await newCampaign();
    const vex = await newCharacter(gm, { name: "Vex", ap: "2", rep: "3" }), moth = await newCharacter(gm, { name: "Moth", ap: "0", rep: "0" });
    await change(gm, { edge: 4 });
    const body = { last: null, members: [{ id: vex.id, ap: [0, 1, 5], rep: [0, 1] }, { id: moth.id, ap: [], rep: [5] }] };
    const res = await api("POST", "/api/table/debrief", gm, body);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ edge: 0, members: [{ name: "Vex", ap: 3, rep: 2 }, { name: "Moth", ap: 0, rep: -1 }] });
    expect(await sheetOf(vex.edit)).toMatchObject({ ap: "5", rep: "5" });
    expect(await sheetOf(moth.edit)).toMatchObject({ ap: "0", rep: "0" });
    // The same form sent again, from another page that has not seen it done.
    expect((await api("POST", "/api/table/debrief", gm, body)).status).toBe(409);
    expect(await sheetOf(vex.edit)).toMatchObject({ ap: "5" });
    const { debriefedAt } = (await read(gm)) as Table & { debriefedAt: number };
    expect((await api("POST", "/api/table/debrief", gm, { last: debriefedAt, members: [{ id: vex.id, ap: [0], rep: [] }] })).status).toBe(200);
    expect(await sheetOf(vex.edit)).toMatchObject({ ap: "6" });
  });

  it("refuses answers that are not answers, other Campaigns' characters, and players", async () => {
    const a = await newCampaign(), b = await newCampaign();
    const vex = await newCharacter(a.gm, { name: "Vex" }), other = await newCharacter(b.gm, { name: "Juno", ap: "1" });
    const one = { id: vex.id, ap: [0], rep: [] };
    for (const members of [undefined, [], [null], [one, one], [{ ...one, ap: [7] }], [{ ...one, ap: [0, 0] }], [{ ...one, rep: [-1] }], [one, { ...one, id: other.id }]]) expect((await api("POST", "/api/table/debrief", a.gm, { members })).status).toBe(400);
    expect((await api("POST", "/api/table/debrief", vex.edit, { members: [one] })).status).toBe(403);
    expect((await api("GET", "/api/table/debrief", vex.edit)).status).toBe(403);
    expect(await sheetOf(other.edit)).toMatchObject({ ap: "1" });
    expect(((await (await api("GET", "/api/table/debrief", a.gm)).json()) as { ap: string[]; rep: object[] }).ap).toHaveLength(7);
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
