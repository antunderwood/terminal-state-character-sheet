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
  const body = (await (await api("POST", "/api/campaigns", undefined, { name: "Neon Rain" })).json()) as {
    gmLink: string;
    joinLink: string;
  };
  return { gm: tokenOf(body.gmLink), join: tokenOf(body.joinLink) };
}

async function addCharacter(gm: string) {
  return ((await (await api("POST", "/api/roster/characters", gm)).json()) as { id: string }).id;
}

type Scenario = { id: string; name: string; notes: string; participants: string[]; createdAt: number };
const list = async (gm: string) =>
  ((await (await api("GET", "/api/scenarios", gm)).json()) as { scenarios: Scenario[] }).scenarios;
const create = (gm: string, body: unknown) => api("POST", "/api/scenarios", gm, body);

describe("Scenarios: create and list", () => {
  it("creates a Scenario with a trimmed name, empty notes and no participants", async () => {
    const { gm } = await newCampaign();
    const res = await create(gm, { name: "  The Heist  " });
    expect(res.status).toBe(201);
    const made = (await res.json()) as Scenario;
    expect(made).toMatchObject({ name: "The Heist", notes: "", participants: [] });
    expect(typeof made.id).toBe("string");
    expect(typeof made.createdAt).toBe("number");
    expect(await list(gm)).toEqual([made]);
  });

  it("lists Scenarios in the order they were created", async () => {
    const { gm } = await newCampaign();
    for (const name of ["First", "Second", "Third", "Fourth"]) await create(gm, { name });
    expect((await list(gm)).map((s) => s.name)).toEqual(["First", "Second", "Third", "Fourth"]);
  });

  it("rejects a bad name, bad notes or a body that is not JSON", async () => {
    const { gm } = await newCampaign();
    for (const body of [{}, { name: "" }, { name: "   " }, { name: 5 }, { name: "x".repeat(101) }, { name: "ok", notes: 5 }]) {
      expect((await create(gm, body)).status).toBe(400);
    }
    expect((await create(gm, { name: "x".repeat(100) })).status).toBe(201);
    expect((await create(gm, { name: "ok", notes: "n".repeat(20_001) })).status).toBe(400);
    expect((await api("POST", "/api/scenarios", gm, undefined)).status).toBe(400);
    expect(await list(gm)).toHaveLength(1);
  });
});

const get = (gm: string, id: string) => api("GET", `/api/scenarios/${id}`, gm);
const patch = (gm: string, id: string, body: unknown) => api("PATCH", `/api/scenarios/${id}`, gm, body);
const make = async (gm: string, body: unknown = { name: "Run" }) => ((await (await create(gm, body)).json()) as Scenario).id;

describe("Scenarios: rename and notes", () => {
  it("renames a Scenario and keeps its place in the list", async () => {
    const { gm } = await newCampaign();
    const a = await make(gm, { name: "A" });
    await make(gm, { name: "B" });
    const res = await patch(gm, a, { name: "  A, renamed " });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: a, name: "A, renamed" });
    expect((await list(gm)).map((s) => s.name)).toEqual(["A, renamed", "B"]);
  });

  it("writes and rewrites notes without touching the name", async () => {
    const { gm } = await newCampaign();
    const id = await make(gm, { name: "Heist", notes: "first draft" });
    expect(await (await get(gm, id)).json()).toMatchObject({ name: "Heist", notes: "first draft" });
    await patch(gm, id, { notes: "Line one\nLine two <b>bold</b>" });
    expect(await (await get(gm, id)).json()).toMatchObject({ name: "Heist", notes: "Line one\nLine two <b>bold</b>" });
    await patch(gm, id, { notes: "" });
    expect(((await (await get(gm, id)).json()) as Scenario).notes).toBe("");
  });

  it("rejects a bad rename or notes and changes nothing", async () => {
    const { gm } = await newCampaign();
    const id = await make(gm, { name: "Keep", notes: "keep" });
    for (const body of [{ name: "" }, { name: "x".repeat(101) }, { notes: 1 }, { notes: "n".repeat(20_001) }]) {
      expect((await patch(gm, id, body)).status).toBe(400);
    }
    expect((await api("PATCH", `/api/scenarios/${id}`, gm, undefined)).status).toBe(400);
    expect(await (await get(gm, id)).json()).toMatchObject({ name: "Keep", notes: "keep" });
  });
});

describe("Scenarios: participants", () => {
  it("chooses participants at creation and replaces them on edit", async () => {
    const { gm } = await newCampaign();
    const [a, b, c] = [await addCharacter(gm), await addCharacter(gm), await addCharacter(gm)];
    const id = await make(gm, { name: "Heist", participants: [a, b] });
    expect(((await (await get(gm, id)).json()) as Scenario).participants.sort()).toEqual([a, b].sort());
    await patch(gm, id, { participants: [c, a] });
    expect(((await (await get(gm, id)).json()) as Scenario).participants.sort()).toEqual([a, c].sort());
    await patch(gm, id, { name: "Renamed" });
    expect(((await (await get(gm, id)).json()) as Scenario).participants).toHaveLength(2);
    await patch(gm, id, { participants: [] });
    expect(((await (await get(gm, id)).json()) as Scenario).participants).toEqual([]);
  });

  it("shows each Scenario's own participants in the list, and ignores repeated ids", async () => {
    const { gm } = await newCampaign();
    const [a, b] = [await addCharacter(gm), await addCharacter(gm)];
    await make(gm, { name: "One", participants: [a, a] });
    await make(gm, { name: "Two", participants: [b] });
    expect((await list(gm)).map((s) => s.participants)).toEqual([[a], [b]]);
  });

  it("refuses a character of another Campaign or an unknown id, and writes nothing", async () => {
    const one = await newCampaign();
    const two = await newCampaign();
    const mine = await addCharacter(one.gm);
    const theirs = await addCharacter(two.gm);
    expect((await create(one.gm, { name: "X", participants: [mine, theirs] })).status).toBe(400);
    expect((await create(one.gm, { name: "X", participants: ["nope"] })).status).toBe(400);
    expect((await create(one.gm, { name: "X", participants: "all" })).status).toBe(400);
    expect(await list(one.gm)).toHaveLength(0);
    const id = await make(one.gm, { name: "Y", participants: [mine] });
    expect((await patch(one.gm, id, { participants: [theirs] })).status).toBe(400);
    expect(((await (await get(one.gm, id)).json()) as Scenario).participants).toEqual([mine]);
  });
});

describe("Scenarios: permissions", () => {
  it("is GM only: Join and Edit tokens get 403, no token gets 401", async () => {
    const { gm, join } = await newCampaign();
    const id = await make(gm);
    const { editLink } = (await (await api("POST", "/api/join", join)).json()) as { editLink: string };
    for (const t of [join, tokenOf(editLink)]) {
      expect((await api("GET", "/api/scenarios", t)).status).toBe(403);
      expect((await create(t, { name: "Nope" })).status).toBe(403);
      expect((await get(t, id)).status).toBe(403);
      expect((await patch(t, id, { name: "Nope" })).status).toBe(403);
    }
    expect((await api("GET", "/api/scenarios")).status).toBe(401);
    expect((await api("POST", "/api/scenarios", undefined, { name: "Nope" })).status).toBe(401);
    expect((await list(gm)).map((s) => s.name)).toEqual(["Run"]);
  });

  it("keeps Campaigns apart: another GM sees none and gets 404 for these ids", async () => {
    const one = await newCampaign();
    const two = await newCampaign();
    const id = await make(one.gm, { name: "Mine", notes: "secret" });
    await make(two.gm, { name: "Theirs" });
    expect((await list(two.gm)).map((s) => s.name)).toEqual(["Theirs"]);
    expect((await get(two.gm, id)).status).toBe(404);
    expect((await patch(two.gm, id, { name: "Hijack", notes: "x" })).status).toBe(404);
    expect(await (await get(one.gm, id)).json()).toMatchObject({ name: "Mine", notes: "secret" });
  });

  it("answers 404 for an unknown id and for unsupported methods", async () => {
    const { gm } = await newCampaign();
    expect((await get(gm, "missing")).status).toBe(404);
    expect((await patch(gm, "missing", { name: "x" })).status).toBe(404);
    expect((await api("DELETE", "/api/scenarios/missing", gm)).status).toBe(404);
  });
});
