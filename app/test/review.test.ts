import { exports } from "cloudflare:workers";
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

async function newCampaign() {
  const body = (await (await api("POST", "/api/campaigns", undefined, { name: "Review" })).json()) as {
    gmLink: string;
    joinLink: string;
  };
  return { gm: tokenOf(body.gmLink), join: tokenOf(body.joinLink) };
}

async function addCharacter(gm: string, sheet: object = { name: "Vex" }) {
  const made = (await (await api("POST", "/api/roster/characters", gm)).json()) as { id: string; editLink: string };
  await api("PUT", `/api/roster/characters/${made.id}`, gm, { sheet, overwrite: true });
  return { id: made.id, edit: tokenOf(made.editLink) };
}

const rosterOf = async (gm: string) =>
  ((await (await api("GET", "/api/roster", gm)).json()) as { characters: Record<string, unknown>[] }).characters;

describe("Start and End with a participant in the trash", () => {
  it("refuses Start with 409 naming the trash, writes nothing, and works after a restore", async () => {
    const { gm } = await newCampaign();
    const a = await addCharacter(gm, { name: "A" });
    const b = await addCharacter(gm, { name: "B" });
    const sc = (await (await api("POST", "/api/scenarios", gm, { name: "Run", participants: [a.id, b.id] })).json()) as { id: string };
    await api("DELETE", `/api/roster/characters/${b.id}`, gm);
    const res = await api("POST", `/api/scenarios/${sc.id}/start`, gm);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(/trash.*restor/i);
    expect(await (await api("GET", `/api/scenarios/${sc.id}`, gm)).json()).toMatchObject({ status: "not_started" });
    expect(((await (await api("GET", `/api/scenarios/${sc.id}/snapshots`, gm)).json()) as { snapshots: unknown[] }).snapshots).toEqual([]);
    await api("POST", `/api/trash/characters/${b.id}/restore`, gm);
    expect((await api("POST", `/api/scenarios/${sc.id}/start`, gm)).status).toBe(200);
  });

  it("refuses End with 409 naming the trash and leaves the Scenario running", async () => {
    const { gm } = await newCampaign();
    const a = await addCharacter(gm, { name: "A" });
    const sc = (await (await api("POST", "/api/scenarios", gm, { name: "Run", participants: [a.id] })).json()) as { id: string };
    await api("POST", `/api/scenarios/${sc.id}/start`, gm);
    await api("DELETE", `/api/roster/characters/${a.id}`, gm);
    const res = await api("POST", `/api/scenarios/${sc.id}/end`, gm);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(/trash.*restor/i);
    expect(await (await api("GET", `/api/scenarios/${sc.id}`, gm)).json()).toMatchObject({ status: "running" });
    await api("POST", `/api/trash/characters/${a.id}/restore`, gm);
    expect((await api("POST", `/api/scenarios/${sc.id}/end`, gm)).status).toBe(200);
    const snaps = ((await (await api("GET", `/api/scenarios/${sc.id}/snapshots`, gm)).json()) as { snapshots: { kind: string }[] }).snapshots;
    expect(snaps.map((s) => s.kind).sort()).toEqual(["end", "start"]);
  });
});

describe("DELETE on unknown paths", () => {
  it("answers 404 whatever the token, and only the real delete routes need a GM token", async () => {
    const { gm, join } = await newCampaign();
    const c = await addCharacter(gm);
    for (const path of ["/api/nothing", "/api/campaign", "/api/character", "/api/roster", "/api/roster/characters", "/api/trash"]) {
      for (const token of [undefined, join, c.edit, gm]) {
        expect([path, token === gm, (await api("DELETE", path, token)).status]).toEqual([path, token === gm, 404]);
      }
    }
    expect((await api("DELETE", `/api/roster/characters/${c.id}`)).status).toBe(401);
    expect((await api("DELETE", `/api/roster/characters/${c.id}`, c.edit)).status).toBe(403);
    expect((await api("DELETE", `/api/roster/characters/${c.id}`, gm)).status).toBe(204);
  });
});

describe("Scenario edits racing a delete", () => {
  it("a PATCH after a delete is a 404 and leaves the trashed Scenario unchanged", async () => {
    const { gm } = await newCampaign();
    const sc = (await (await api("POST", "/api/scenarios", gm, { name: "Keep" })).json()) as { id: string };
    await api("DELETE", `/api/scenarios/${sc.id}`, gm);
    expect((await api("PATCH", `/api/scenarios/${sc.id}`, gm, { name: "Changed" })).status).toBe(404);
    await api("POST", `/api/trash/scenarios/${sc.id}/restore`, gm);
    expect(await (await api("GET", `/api/scenarios/${sc.id}`, gm)).json()).toMatchObject({ name: "Keep" });
  });
});

describe("Sheet validation on import and save", () => {
  const bad: [string, unknown][] = [
    ["a null value", { name: null }],
    ["an array value", { name: ["a"] }],
    ["an object value", { name: { a: 1 } }],
    ["an _ov that is not a list", { _ov: "hp" }],
    ["an _ov with a non-string", { _ov: ["hp", 3] }],
    ["a _b that is an array", { _b: [1] }],
    ["a _b that is a string", { _b: "x" }],
    ["a _b that is null", { _b: null }],
    ["a _sketch that is not a string", { _sketch: 5 }],
    ["a _v of zero", { _v: 0 }],
    ["a negative _v", { _v: -1 }],
    ["a fractional _v", { _v: 1.5 }],
    ["a string _v", { _v: "1" }],
  ];

  it("rejects bad shapes on join and GM import with 400 and creates nothing", async () => {
    const c = await newCampaign();
    for (const [label, sheet] of bad) {
      expect([label, (await api("POST", "/api/join", c.join, { sheet })).status]).toEqual([label, 400]);
      expect([label, (await api("POST", "/api/roster/characters", c.gm, { sheet })).status]).toEqual([label, 400]);
    }
    expect(await rosterOf(c.gm)).toEqual([]);
  });

  it("rejects bad shapes on a save with 400 and leaves the stored sheet and rev alone", async () => {
    const c = await newCampaign();
    const ch = await addCharacter(c.gm, { name: "Safe" });
    for (const [label, sheet] of bad) {
      expect([label, (await api("PUT", "/api/character", ch.edit, { sheet, overwrite: true })).status]).toEqual([label, 400]);
      expect([label, (await api("PUT", `/api/roster/characters/${ch.id}`, c.gm, { sheet, overwrite: true })).status]).toEqual([label, 400]);
    }
    expect(await (await api("GET", "/api/character", ch.edit)).json()).toEqual({ sheet: { name: "Safe" }, rev: 2, id: expect.any(String), campaign: expect.any(Object) });
  });

  it("accepts strings, booleans and numbers, _ov, _b, _sketch and a positive integer _v", async () => {
    const c = await newCampaign();
    const sheet = { _v: 1, name: "Ok", hpt0: true, _ov: ["hp"], _b: { a: 1 }, _sketch: "", x: 3 };
    expect((await api("POST", "/api/join", c.join, { sheet })).status).toBe(201);
    expect((await api("POST", "/api/roster/characters", c.gm, { sheet })).status).toBe(201);
  });

  it("coerces numeric values to text for the Roster instead of blanking them", async () => {
    const c = await newCampaign();
    const res = await api("POST", "/api/roster/characters", c.gm, {
      sheet: { name: 42, co: 7, hp: 5, hpt0: true, rep: 3, cred: 6 },
    });
    expect(res.status).toBe(201);
    expect(await rosterOf(c.gm)).toMatchObject([{ name: "42", concept: "7", health: 4, rep: 3, cred: "6" }]);
  });
});
