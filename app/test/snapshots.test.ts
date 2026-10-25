import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const ORIGIN = "https://terminal-state.test";
const tokenOf = (link: string) => new URL(link).hash.replace(/^#[a-z]+=/, "");

async function api(method: string, path: string, token?: string, body?: object) {
  if (method === "PUT" && body && !("baseRev" in body) && !("overwrite" in body)) body = { ...body, overwrite: true };
  return exports.default.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { ...(token ? { "x-link-token": token } : {}), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function newCampaign() {
  const body = (await (await api("POST", "/api/campaigns", undefined, { name: "Snap Campaign" })).json()) as {
    gmLink: string;
    joinLink: string;
  };
  return { gm: tokenOf(body.gmLink), join: tokenOf(body.joinLink) };
}

// A character with the given sheet, saved through the GM endpoint.
async function addCharacter(gm: string, sheet: object = { name: "Vex" }) {
  const made = (await (await api("POST", "/api/roster/characters", gm)).json()) as { id: string; editLink: string };
  await api("PUT", `/api/roster/characters/${made.id}`, gm, { sheet });
  return { id: made.id, edit: tokenOf(made.editLink) };
}

type Scenario = { id: string; status: string; participants: string[] };
type SnapshotInfo = { id: string; characterId: string; kind: "start" | "end"; rev: number; schemaVersion: number | null; takenAt: number };
const scenario = async (gm: string, participants: string[] = []) =>
  ((await (await api("POST", "/api/scenarios", gm, { name: "Run", participants })).json()) as Scenario).id;
const start = (gm: string, id: string) => api("POST", `/api/scenarios/${id}/start`, gm);
const end = (gm: string, id: string) => api("POST", `/api/scenarios/${id}/end`, gm);
const snapshots = async (gm: string, id: string) =>
  ((await (await api("GET", `/api/scenarios/${id}/snapshots`, gm)).json()) as { snapshots: SnapshotInfo[] }).snapshots;
const readSnap = (token: string, id: string) => api("GET", `/api/snapshots/${id}`, token);

const vexV1 = { _v: 1, name: "Vex", hp: "5", hpt0: true };

describe("Snapshots: start and end a Scenario", () => {
  it("a new Scenario is not started and has no Snapshots", async () => {
    const { gm } = await newCampaign();
    const id = await scenario(gm);
    expect(await (await api("GET", `/api/scenarios/${id}`, gm)).json()).toMatchObject({ status: "not_started" });
    expect(await snapshots(gm, id)).toEqual([]);
  });

  it("starting freezes a start Snapshot of each participant, with its revision and schema version", async () => {
    const { gm } = await newCampaign();
    const vex = await addCharacter(gm, vexV1);
    const kira = await addCharacter(gm, { name: "Kira" });
    await addCharacter(gm, { name: "Bystander" });
    const id = await scenario(gm, [vex.id, kira.id]);
    const res = await start(gm, id);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id, status: "running" });
    const snaps = await snapshots(gm, id);
    expect(snaps.map((s) => [s.characterId, s.kind]).sort()).toEqual([[vex.id, "start"], [kira.id, "start"]].sort());
    const vexSnap = snaps.find((s) => s.characterId === vex.id)!;
    expect(vexSnap).toMatchObject({ rev: 2, schemaVersion: 1 });
    expect(typeof vexSnap.takenAt).toBe("number");
    expect(snaps.find((s) => s.characterId === kira.id)!.schemaVersion).toBeNull();
    const read = await readSnap(gm, vexSnap.id);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ sheet: vexV1, kind: "start", characterId: vex.id, scenarioId: id, rev: 2 });
  });

  it("ending freezes an end Snapshot of each participant and marks the Scenario ended", async () => {
    const { gm } = await newCampaign();
    const vex = await addCharacter(gm, vexV1);
    const id = await scenario(gm, [vex.id]);
    await start(gm, id);
    await api("PUT", `/api/roster/characters/${vex.id}`, gm, { sheet: { ...vexV1, hpt1: true } });
    const res = await end(gm, id);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ended" });
    const snaps = await snapshots(gm, id);
    expect(snaps.map((s) => s.kind).sort()).toEqual(["end", "start"]);
    const endSnap = snaps.find((s) => s.kind === "end")!;
    expect(endSnap.rev).toBe(3);
    expect(await (await readSnap(gm, endSnap.id)).json()).toMatchObject({ sheet: { ...vexV1, hpt1: true } });
  });

  it("starts and ends in order only: 409 otherwise, and nothing extra is written", async () => {
    const { gm } = await newCampaign();
    const vex = await addCharacter(gm);
    const id = await scenario(gm, [vex.id]);
    expect((await end(gm, id)).status).toBe(409);
    expect((await start(gm, id)).status).toBe(200);
    expect((await start(gm, id)).status).toBe(409);
    expect((await end(gm, id)).status).toBe(200);
    expect((await end(gm, id)).status).toBe(409);
    expect((await start(gm, id)).status).toBe(409);
    expect(await snapshots(gm, id)).toHaveLength(2);
  });

  it("a Scenario with no participants can still start and end", async () => {
    const { gm } = await newCampaign();
    const id = await scenario(gm);
    expect((await start(gm, id)).status).toBe(200);
    expect((await end(gm, id)).status).toBe(200);
    expect(await snapshots(gm, id)).toEqual([]);
  });

  it("participants cannot change once started, but name and notes can", async () => {
    const { gm } = await newCampaign();
    const [a, b] = [await addCharacter(gm), await addCharacter(gm)];
    const id = await scenario(gm, [a.id]);
    await start(gm, id);
    expect((await api("PATCH", `/api/scenarios/${id}`, gm, { participants: [b.id] })).status).toBe(400);
    const ok = await api("PATCH", `/api/scenarios/${id}`, gm, { name: "Renamed", notes: "n" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ name: "Renamed", participants: [a.id] });
    await end(gm, id);
    expect((await api("PATCH", `/api/scenarios/${id}`, gm, { participants: [] })).status).toBe(400);
  });
});

describe("Snapshots: frozen against later edits", () => {
  it("a Snapshot keeps the sheet as it was after the live character is edited", async () => {
    const { gm } = await newCampaign();
    const vex = await addCharacter(gm, { name: "Before" });
    const id = await scenario(gm, [vex.id]);
    await start(gm, id);
    await api("PUT", `/api/roster/characters/${vex.id}`, gm, { sheet: { name: "After" } });
    await api("PUT", "/api/character", vex.edit, { sheet: { name: "After again" } });
    const [snap] = await snapshots(gm, id);
    expect(await (await readSnap(gm, snap.id)).json()).toMatchObject({ sheet: { name: "Before" } });
  });
});

describe("Snapshots: permissions", () => {
  it("is GM only: Edit and Join tokens get 403, no token 401, another Campaign's GM 404", async () => {
    const { gm, join } = await newCampaign();
    const other = await newCampaign();
    const vex = await addCharacter(gm);
    const id = await scenario(gm, [vex.id]);
    await start(gm, id);
    const [snap] = await snapshots(gm, id);
    for (const t of [join, vex.edit]) {
      expect((await readSnap(t, snap.id)).status).toBe(403);
      expect((await api("GET", `/api/scenarios/${id}/snapshots`, t)).status).toBe(403);
      expect((await start(t, id)).status).toBe(403);
      expect((await end(t, id)).status).toBe(403);
      expect((await api("POST", `/api/snapshots/${snap.id}/restore`, t)).status).toBe(403);
    }
    expect((await api("GET", `/api/snapshots/${snap.id}`)).status).toBe(401);
    expect((await readSnap(other.gm, snap.id)).status).toBe(404);
    expect((await api("POST", `/api/snapshots/${snap.id}/restore`, other.gm)).status).toBe(404);
    expect((await api("GET", `/api/scenarios/${id}/snapshots`, other.gm)).status).toBe(404);
    expect((await start(other.gm, id)).status).toBe(404);
    expect((await end(other.gm, id)).status).toBe(404);
    expect((await readSnap(gm, "missing")).status).toBe(404);
    expect((await api("GET", "/api/scenarios/missing/snapshots", gm)).status).toBe(404);
  });
});

describe("Snapshots: restore", () => {
  it("replaces the live sheet and Roster summary and bumps the revision; the Snapshot stays", async () => {
    const { gm } = await newCampaign();
    const vex = await addCharacter(gm, { _v: 1, name: "Vex", hp: "5", hpt0: true, cred: "D8" });
    const id = await scenario(gm, [vex.id]);
    await start(gm, id);
    await api("PUT", `/api/roster/characters/${vex.id}`, gm, { sheet: { _v: 1, name: "Ruined", hp: "5", hpt0: true, hpt1: true } });
    const [snap] = await snapshots(gm, id);
    const res = await api("POST", `/api/snapshots/${snap.id}/restore`, gm);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rev: 4 });
    const live = (await (await api("GET", `/api/roster/characters/${vex.id}`, gm)).json()) as { sheet: object; rev: number };
    expect(live).toEqual({ sheet: { _v: 1, name: "Vex", hp: "5", hpt0: true, cred: "D8" }, rev: 4 });
    const row = ((await (await api("GET", "/api/roster", gm)).json()) as { characters: Record<string, unknown>[] }).characters[0];
    expect(row).toMatchObject({ name: "Vex", health: 4, cred: "D8" });
    // restoring again works, and the Snapshot is still readable
    expect((await api("POST", `/api/snapshots/${snap.id}/restore`, gm)).status).toBe(200);
    expect(await (await readSnap(gm, snap.id)).json()).toMatchObject({ sheet: { name: "Vex" } });
    expect(await snapshots(gm, id)).toHaveLength(1);
  });

  it("follows the revision contract: an editor holding the old revision gets a 409 with the new one", async () => {
    const { gm } = await newCampaign();
    const vex = await addCharacter(gm, { name: "Vex" });
    const id = await scenario(gm, [vex.id]);
    await start(gm, id);
    const loaded = (await (await api("GET", "/api/character", vex.edit)).json()) as { rev: number };
    const [snap] = await snapshots(gm, id);
    const { rev } = (await (await api("POST", `/api/snapshots/${snap.id}/restore`, gm)).json()) as { rev: number };
    expect(rev).toBe(loaded.rev + 1);
    const stale = await api("PUT", "/api/character", vex.edit, { sheet: { name: "Late" }, baseRev: loaded.rev });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ rev });
    expect((await (await api("GET", "/api/character", vex.edit)).json()) as object).toMatchObject({ sheet: { name: "Vex" } });
  });
});
