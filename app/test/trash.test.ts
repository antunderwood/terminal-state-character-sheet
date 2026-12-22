import { createExecutionContext, createScheduledController, waitOnExecutionContext } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { purgeTrash } from "../src/trash";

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

async function addCharacter(gm: string, name = "Vex") {
  const body = (await (await api("POST", "/api/roster/characters", gm, { sheet: { name, co: "Fixer" } })).json()) as {
    id: string;
    editLink: string;
  };
  return { id: body.id, edit: tokenOf(body.editLink) };
}

type Item = { kind: "character" | "scenario"; id: string; name: string | null; deletedAt: number; daysLeft: number };
const trash = async (gm: string) => ((await (await api("GET", "/api/trash", gm)).json()) as { items: Item[] }).items;
const roster = async (gm: string) =>
  ((await (await api("GET", "/api/roster", gm)).json()) as { characters: { id: string; name: string }[] }).characters;
type Scenario = { id: string; name: string; participants: string[] };
const scenarios = async (gm: string) =>
  ((await (await api("GET", "/api/scenarios", gm)).json()) as { scenarios: Scenario[] }).scenarios;
const newScenario = async (gm: string, body: unknown) =>
  (await (await api("POST", "/api/scenarios", gm, body)).json()) as Scenario;

describe("Trash: characters", () => {
  it("deleting a character removes it from the Roster and lists it in the trash with 30 days left", async () => {
    const { gm } = await newCampaign();
    const keep = await addCharacter(gm, "Keep");
    const gone = await addCharacter(gm, "Gone");
    expect((await api("DELETE", `/api/roster/characters/${gone.id}`, gm)).status).toBe(204);
    expect((await roster(gm)).map((c) => c.id)).toEqual([keep.id]);
    const items = await trash(gm);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "character", id: gone.id, name: "Gone", daysLeft: 30 });
    expect(typeof items[0].deletedAt).toBe("number");
  });

  it("a deleted character's GM endpoints and Edit link behave as unknown until restored", async () => {
    const { gm } = await newCampaign();
    const c = await addCharacter(gm);
    await api("DELETE", `/api/roster/characters/${c.id}`, gm);
    const path = `/api/roster/characters/${c.id}`;
    expect((await api("GET", path, gm)).status).toBe(404);
    expect((await api("PUT", path, gm, { sheet: {}, overwrite: true })).status).toBe(404);
    expect((await api("POST", `${path}/reissue`, gm)).status).toBe(404);
    expect((await api("DELETE", path, gm)).status).toBe(404);
    const dead = await api("GET", "/api/character", c.edit);
    const unknown = await api("GET", "/api/character", "no-such-token");
    expect(dead.status).toBe(unknown.status);
    expect(await dead.json()).toEqual(await unknown.json());
    expect((await api("PUT", "/api/character", c.edit, { sheet: {}, overwrite: true })).status).toBe(401);
  });

  it("restore brings the character back with its sheet, revision and the same Edit link", async () => {
    const { gm } = await newCampaign();
    const c = await addCharacter(gm, "Vex");
    await api("PUT", "/api/character", c.edit, { sheet: { name: "Vex", co: "Hacker" }, baseRev: 1 });
    await api("DELETE", `/api/roster/characters/${c.id}`, gm);
    expect((await api("POST", `/api/trash/characters/${c.id}/restore`, gm)).status).toBe(204);
    expect(await trash(gm)).toEqual([]);
    expect((await roster(gm)).map((r) => r.name)).toEqual(["Vex"]);
    const loaded = (await (await api("GET", "/api/character", c.edit)).json()) as { sheet: { co: string }; rev: number };
    expect(loaded).toEqual({ sheet: { name: "Vex", co: "Hacker" }, rev: 2, id: expect.any(String), campaign: expect.any(Object) });
    expect((await api("POST", `/api/trash/characters/${c.id}/restore`, gm)).status).toBe(404);
  });
});

describe("Trash: Scenarios", () => {
  it("deleting a Scenario removes it from the list; restore brings it back with notes and participants", async () => {
    const { gm } = await newCampaign();
    const c = await addCharacter(gm);
    const sc = await newScenario(gm, { name: "Heist", notes: "Bring rope", participants: [c.id] });
    expect((await api("DELETE", `/api/scenarios/${sc.id}`, gm)).status).toBe(204);
    expect(await scenarios(gm)).toEqual([]);
    expect((await api("GET", `/api/scenarios/${sc.id}`, gm)).status).toBe(404);
    expect((await api("PATCH", `/api/scenarios/${sc.id}`, gm, { name: "x" })).status).toBe(404);
    expect((await trash(gm))[0]).toMatchObject({ kind: "scenario", id: sc.id, name: "Heist", daysLeft: 30 });
    expect((await api("POST", `/api/trash/scenarios/${sc.id}/restore`, gm)).status).toBe(204);
    expect(await scenarios(gm)).toMatchObject([{ id: sc.id, name: "Heist", notes: "Bring rope", participants: [c.id] }]);
    expect(await trash(gm)).toEqual([]);
  });

  it("a deleted character drops out of Scenario participants and returns on restore", async () => {
    const { gm } = await newCampaign();
    const a = await addCharacter(gm, "A");
    const b = await addCharacter(gm, "B");
    const sc = await newScenario(gm, { name: "Heist", participants: [a.id, b.id] });
    await api("DELETE", `/api/roster/characters/${b.id}`, gm);
    expect((await scenarios(gm))[0].participants).toEqual([a.id]);
    // Editing the Scenario while B is in the trash must not lose B, and B cannot be added by id.
    await api("PATCH", `/api/scenarios/${sc.id}`, gm, { participants: [a.id] });
    expect((await api("PATCH", `/api/scenarios/${sc.id}`, gm, { participants: [a.id, b.id] })).status).toBe(400);
    await api("POST", `/api/trash/characters/${b.id}/restore`, gm);
    expect((await scenarios(gm))[0].participants.sort()).toEqual([a.id, b.id].sort());
  });
});

describe("Trash: permissions", () => {
  it("only the GM of the Campaign can delete, list and restore; others get 403 or 404", async () => {
    const { gm, join } = await newCampaign();
    const other = await newCampaign();
    const c = await addCharacter(gm);
    const sc = await newScenario(gm, { name: "S" });
    for (const token of [join, c.edit]) {
      expect((await api("DELETE", `/api/roster/characters/${c.id}`, token)).status).toBe(403);
      expect((await api("DELETE", `/api/scenarios/${sc.id}`, token)).status).toBe(403);
      expect((await api("GET", "/api/trash", token)).status).toBe(403);
      expect((await api("POST", `/api/trash/characters/${c.id}/restore`, token)).status).toBe(403);
    }
    expect((await api("GET", "/api/trash")).status).toBe(401);
    expect((await api("DELETE", `/api/roster/characters/${c.id}`, other.gm)).status).toBe(404);
    expect((await api("DELETE", `/api/scenarios/${sc.id}`, other.gm)).status).toBe(404);
    expect(await roster(gm)).toHaveLength(1);
    await api("DELETE", `/api/roster/characters/${c.id}`, gm);
    await api("DELETE", `/api/scenarios/${sc.id}`, gm);
    expect(await trash(other.gm)).toEqual([]);
    expect((await api("POST", `/api/trash/characters/${c.id}/restore`, other.gm)).status).toBe(404);
    expect((await api("POST", `/api/trash/scenarios/${sc.id}/restore`, other.gm)).status).toBe(404);
    expect(await trash(gm)).toHaveLength(2);
  });
});

const DAY = 86_400_000;
async function runPurgeAt(time: number) {
  const ctx = createExecutionContext();
  await worker.scheduled(createScheduledController({ scheduledTime: new Date(time), cron: "17 3 * * *" }), env, ctx);
  await waitOnExecutionContext(ctx);
}
const count = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())!.n;

describe("Trash: days left and purge", () => {
  afterEach(() => vi.useRealTimers());

  it("counts the days left down from 30 and never below 0", async () => {
    const { gm } = await newCampaign();
    const c = await addCharacter(gm);
    const start = Date.now();
    await api("DELETE", `/api/roster/characters/${c.id}`, gm);
    vi.useFakeTimers({ toFake: ["Date"] });
    const left = async (days: number) => {
      vi.setSystemTime(start + days * DAY);
      return (await trash(gm))[0].daysLeft;
    };
    expect(await left(0.5)).toBe(30);
    expect(await left(10.5)).toBe(20);
    expect(await left(29.5)).toBe(1);
    expect(await left(31)).toBe(0);
  });

  it("the scheduled handler purges items deleted more than 30 days before its scheduled time, and only those", async () => {
    const { gm } = await newCampaign();
    const old = await addCharacter(gm, "Old");
    const recent = await addCharacter(gm, "Recent");
    const live = await addCharacter(gm, "Live");
    const oldScenario = await newScenario(gm, { name: "Old scenario", participants: [live.id] });
    await api("DELETE", `/api/roster/characters/${old.id}`, gm);
    await api("DELETE", `/api/scenarios/${oldScenario.id}`, gm);
    const deletedOld = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(deletedOld + 20 * DAY);
    await api("DELETE", `/api/roster/characters/${recent.id}`, gm);
    vi.useRealTimers();

    await runPurgeAt(deletedOld + 29 * DAY);
    expect((await trash(gm)).map((i) => i.id).sort()).toEqual([old.id, oldScenario.id, recent.id].sort());

    await runPurgeAt(deletedOld + 31 * DAY);
    expect((await trash(gm)).map((i) => i.id)).toEqual([recent.id]);
    expect((await api("POST", `/api/trash/characters/${old.id}/restore`, gm)).status).toBe(404);
    expect((await api("POST", `/api/trash/scenarios/${oldScenario.id}/restore`, gm)).status).toBe(404);
    expect((await api("GET", "/api/character", old.edit)).status).toBe(401);
    expect((await roster(gm)).map((c) => c.id)).toEqual([live.id]);
    expect(await count(`SELECT count(*) AS n FROM scenario_participant WHERE scenario_id = '${oldScenario.id}'`)).toBe(0);
  });

  it("purging a character also removes its Scenario participations, but not the Scenario", async () => {
    const { gm } = await newCampaign();
    const a = await addCharacter(gm, "A");
    const b = await addCharacter(gm, "B");
    const sc = await newScenario(gm, { name: "S", participants: [a.id, b.id] });
    await api("DELETE", `/api/roster/characters/${b.id}`, gm);
    await runPurgeAt(Date.now() + 31 * DAY);
    expect(await scenarios(gm)).toMatchObject([{ id: sc.id, participants: [a.id] }]);
    expect(await count(`SELECT count(*) AS n FROM scenario_participant WHERE scenario_id = '${sc.id}'`)).toBe(1);
  });

  it("the retention window is injectable", async () => {
    const { gm } = await newCampaign();
    const c = await addCharacter(gm);
    await api("DELETE", `/api/roster/characters/${c.id}`, gm);
    await purgeTrash(env, Date.now() + 2 * DAY, 3 * DAY);
    expect(await trash(gm)).toHaveLength(1);
    await purgeTrash(env, Date.now() + 4 * DAY, 3 * DAY);
    expect(await trash(gm)).toEqual([]);
  });
});

describe("Trash and Snapshots", () => {
  const snapCount = (where: string) => count(`SELECT count(*) AS n FROM scenario_snapshot WHERE ${where}`);
  const started = async (gm: string, characters: string[]) => {
    const sc = await newScenario(gm, { name: "S", participants: characters });
    await api("POST", `/api/scenarios/${sc.id}/start`, gm);
    const { snapshots } = (await (await api("GET", `/api/scenarios/${sc.id}/snapshots`, gm)).json()) as { snapshots: { id: string }[] };
    return { id: sc.id, snaps: snapshots.map((s) => s.id) };
  };

  it("purging a Scenario deletes its Snapshots; a not-yet-expired one keeps them", async () => {
    const { gm } = await newCampaign();
    const a = await addCharacter(gm, "A");
    const s = await started(gm, [a.id]);
    await api("DELETE", `/api/scenarios/${s.id}`, gm);
    await runPurgeAt(Date.now() + 29 * DAY);
    expect(await snapCount(`scenario_id = '${s.id}'`)).toBe(1);
    await runPurgeAt(Date.now() + 31 * DAY);
    expect(await snapCount(`scenario_id = '${s.id}'`)).toBe(0);
    expect((await roster(gm)).map((c) => c.id)).toEqual([a.id]);
  });

  it("purging a character deletes its Snapshots but leaves other characters' Snapshots", async () => {
    const { gm } = await newCampaign();
    const a = await addCharacter(gm, "A");
    const b = await addCharacter(gm, "B");
    const s = await started(gm, [a.id, b.id]);
    await api("DELETE", `/api/roster/characters/${b.id}`, gm);
    await runPurgeAt(Date.now() + 29 * DAY);
    expect(await snapCount(`scenario_id = '${s.id}'`)).toBe(2);
    await runPurgeAt(Date.now() + 31 * DAY);
    expect(await snapCount(`character_id = '${b.id}'`)).toBe(0);
    expect(await snapCount(`character_id = '${a.id}'`)).toBe(1);
  });

  it("a Scenario in the trash cannot be started, ended or read for Snapshots, and comes back on restore", async () => {
    const { gm } = await newCampaign();
    const a = await addCharacter(gm, "A");
    const sc = await newScenario(gm, { name: "S", participants: [a.id] });
    await api("DELETE", `/api/scenarios/${sc.id}`, gm);
    expect((await api("POST", `/api/scenarios/${sc.id}/start`, gm)).status).toBe(404);
    expect((await api("POST", `/api/scenarios/${sc.id}/end`, gm)).status).toBe(404);
    expect((await api("GET", `/api/scenarios/${sc.id}/snapshots`, gm)).status).toBe(404);
    expect(await snapCount(`scenario_id = '${sc.id}'`)).toBe(0);
    await api("POST", `/api/trash/scenarios/${sc.id}/restore`, gm);
    expect((await api("POST", `/api/scenarios/${sc.id}/start`, gm)).status).toBe(200);
  });

  it("Snapshots of a trashed Scenario or character are hidden and cannot be restored from, until restored", async () => {
    const { gm } = await newCampaign();
    const a = await addCharacter(gm, "A");
    const s = await started(gm, [a.id]);
    const [snap] = s.snaps;
    await api("DELETE", `/api/roster/characters/${a.id}`, gm);
    expect((await api("GET", `/api/snapshots/${snap}`, gm)).status).toBe(404);
    expect((await api("POST", `/api/snapshots/${snap}/restore`, gm)).status).toBe(404);
    await api("POST", `/api/trash/characters/${a.id}/restore`, gm);
    expect((await api("GET", `/api/snapshots/${snap}`, gm)).status).toBe(200);
    await api("DELETE", `/api/scenarios/${s.id}`, gm);
    expect((await api("GET", `/api/snapshots/${snap}`, gm)).status).toBe(404);
    expect((await api("POST", `/api/snapshots/${snap}/restore`, gm)).status).toBe(404);
    await api("POST", `/api/trash/scenarios/${s.id}/restore`, gm);
    expect((await api("POST", `/api/snapshots/${snap}/restore`, gm)).status).toBe(200);
  });

  it("refuses to start while a participant is in the trash, writing no Snapshots", async () => {
    const { gm } = await newCampaign();
    const a = await addCharacter(gm, "A");
    const b = await addCharacter(gm, "B");
    const sc = await newScenario(gm, { name: "S", participants: [a.id, b.id] });
    await api("DELETE", `/api/roster/characters/${b.id}`, gm);
    expect((await api("POST", `/api/scenarios/${sc.id}/start`, gm)).status).toBe(409);
    expect(await snapCount(`scenario_id = '${sc.id}'`)).toBe(0);
  });
});

