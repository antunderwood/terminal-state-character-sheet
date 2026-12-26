import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { env, exports } from "cloudflare:workers";
import { setRandomSource } from "../src/rolls";
import { hashToken } from "../src/tokens";

const ORIGIN = "https://terminal-state.test";
const SIGNED_IN = { cookie: "__Host-ts_session=share-session" };

async function call(method: string, path: string, headers: Record<string, string>, body?: object) {
  const res = await exports.default.fetch(`${ORIGIN}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, body: JSON.parse(text) };
}
beforeAll(async () => {
  for (const [token, email] of [["share-session", "solo@example.com"], ["other-session", "other@example.com"]]) {
    await env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken(token), email, Date.now() + 3_600_000).run();
  }
});
afterEach(() => setRandomSource(null));

const opener = (link: string) => {
  const token = new URL(link).hash.replace("#adventure=", "");
  return Object.assign((method: string, path: string, body?: object) => call(method, `/api/solo${path}`, { "x-link-token": token }, body), { token });
};
const adventure = async () => opener((await call("POST", "/api/solo", SIGNED_IN, { name: "Siege" })).body.link);
const view = (link: string) => call("GET", "/api/solo/view", { "x-link-token": new URL(link).hash.replace("#view=", "") });
const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

// A job taken with the lie held, a held secret, a track, a crew member, an open NO, notes and lists.
async function played() {
  const api = await adventure();
  const { id: member } = (await api("POST", "/crew", { sheet: { _v: 1, name: "Reyes", st0: true, st1: true, private_note: "sheet only" } })).body;
  const job = (await api("POST", "/jobs", { typed: [2, 1, 4, 5, 6, 2, 8] })).body.job;
  const lie = (await api("POST", `/jobs/${job.id}/take`, { typed: [7], meters: true })).body.job.taken.lie.text as string;
  await api("POST", "/aids", { kind: "secret", text: "The cab has a bomb" });
  const track = (await api("POST", "/aids", { kind: "track", name: "Heat", low: 1, high: 3 })).body.aid;
  await api("PATCH", `/aids/${track.id}`, { notes: { 1: "Quiet", 3: "They storm the flat" } });
  await api("POST", "/scenes", { title: "The tenement" });
  await api("PUT", "/notes", { afterSeq: 3, content: doc("Rain on the stairs."), rev: 0 });
  await api("POST", "/items", { list: "cast", text: "Teo", attitude: "Wary", location: "The unit" });
  await api("POST", "/queries", { question: "Is the unit empty?", confidence: "likely", meter: "survival", check: true, by: member, typed: [4] });
  return { api, job, lie, member };
}

describe("a view-only link", () => {
  it("is off until asked for, stays the same while on, and never comes back once off", async () => {
    const api = await adventure();
    expect((await api("GET", "")).body.viewLink).toBeNull();
    const { viewLink } = (await api("PUT", "/share", { on: true })).body;
    expect(viewLink).toMatch(/^https:\/\/terminal-state\.test\/solo#view=[\w-]{20,}$/);
    expect((await api("PUT", "/share", { on: true })).body.viewLink).toBe(viewLink);
    expect((await api("GET", "")).body.viewLink).toBe(viewLink);
    expect((await view(viewLink)).status).toBe(200);
    expect((await api("PUT", "/share", { on: false })).body.viewLink).toBeNull();
    expect((await view(viewLink)).status).toBe(401);
    expect((await api("PUT", "/share", { on: true })).body.viewLink).not.toBe(viewLink);
    expect((await view(viewLink)).status).toBe(401);
    expect((await api("PUT", "/share", {})).status).toBe(400);
  });

  it("shows the story, and leaves out what is held back until it surfaces", async () => {
    const { api, job, lie, member } = await played();
    const { viewLink } = (await api("PUT", "/share", { on: true })).body;
    const seen = await view(viewLink);
    expect(seen.body).toMatchObject({ name: "Siege", surveillance: 1, survival: 1, crew: [{ name: "Reyes", style: 2 }], job: { offer: { ask: { name: "RETRIEVAL" } } }, tracks: [{ name: "Heat", at: 1, high: 3, note: "Quiet" }] });
    expect(seen.body.events.map((e: any) => e.kind)).toEqual(["job", "take", "scene", "query"]);
    expect(seen.body.notes).toEqual([{ afterSeq: 3, content: doc("Rain on the stairs.") }]);
    expect(seen.text).toContain("Teo");
    for (const hidden of [lie, '"lie"', "bomb", "storm", "sheet only", api.token]) expect(seen.text, hidden).not.toContain(hidden);
    expect(seen.body.crew[0]).not.toHaveProperty("id");
    expect(member).toBeTruthy();

    await api("POST", `/queries/${seen.body.events[3].id}/accept`);
    await api("POST", `/jobs/${job.id}/surface`);
    expect((await view(viewLink)).text).toContain(JSON.stringify(lie).slice(1, -1));
  });

  it("opens nothing else, and no other link opens the view", async () => {
    const { api, member } = await played();
    const { viewLink } = (await api("PUT", "/share", { on: true })).body;
    const token = new URL(viewLink).hash.replace("#view=", "");
    const headers = { "x-link-token": token };
    for (const [method, path, body] of [["GET", ""], ["GET", "/markdown"], ["GET", "/backup"], ["PUT", "/share", { on: false }], ["PUT", "/meters", { survival: 5 }], ["POST", "/scenes", { title: "Mine" }]] as [string, string, object?][]) {
      expect((await call(method, `/api/solo${path}`, headers, body)).status, path).toBe(401);
    }
    for (const path of ["/api/character", "/api/campaign", "/api/saved", "/api/rolls"]) expect((await call("GET", path, headers)).status, path).toBe(401);
    expect((await call("GET", "/api/character", { ...headers, "x-character": member })).status).toBe(401);
    expect((await call("GET", "/api/solo/view", { "x-link-token": api.token })).status).toBe(401);
    expect((await call("GET", "/api/solo/view", {})).status).toBe(401);
  });
});

describe("the line for next time", () => {
  it("is kept with where the story was, goes into a backup, and is not shown to a viewer", async () => {
    const { api } = await played();
    const before = (await api("GET", "")).body;
    expect(before.stopLine).toBe("");
    const seq = before.events.at(-1).seq;
    expect(await api("PUT", "/stop", { text: "  On the roof. Next: the bomb.  " })).toMatchObject({ status: 200, body: { stopLine: "On the roof. Next: the bomb.", stopSeq: seq } });
    const { viewLink } = (await api("PUT", "/share", { on: true })).body;
    expect((await view(viewLink)).text).not.toContain("On the roof");
    const file = (await api("GET", "/backup")).body;
    const copy = opener((await call("POST", "/api/solo/restore", SIGNED_IN, file)).body.link);
    expect((await copy("GET", "")).body).toMatchObject({ stopLine: "On the roof. Next: the bomb.", stopSeq: seq });
    const { stopLine: _, stopSeq: __, ...older } = file;
    expect((await call("POST", "/api/solo/restore", SIGNED_IN, older)).status).toBe(201);
    expect((await call("POST", "/api/solo/restore", SIGNED_IN, { ...file, stopSeq: 9999 })).status).toBe(400);
    expect((await api("PUT", "/stop", { text: "x".repeat(301) })).status).toBe(400);
    expect((await api("PUT", "/stop", { text: "" })).body.stopLine).toBe("");
  });
});

describe("a backup file", () => {
  const restore = (file: object, headers: Record<string, string> = SIGNED_IN) => call("POST", "/api/solo/restore", headers, file);

  it("starts a separate copy that can be played on, and gives the same file again", async () => {
    const { api } = await played();
    const file = (await api("GET", "/backup")).body;
    const made = await restore(file);
    expect(made.status).toBe(201);
    const copy = opener(made.body.link);
    expect((await copy("GET", "/backup")).body).toEqual(file);
    const before = (await api("GET", "")).body, now = (await copy("GET", "")).body;
    expect(now).toMatchObject({ name: "Siege", survival: 1, viewLink: null, crew: [{ name: "Reyes", style: 2 }], job: { taken: { surfaced: false } } });
    expect(now.crew[0].id).not.toBe(before.crew[0].id);
    // The open NO, the job and who asked all point inside the copy.
    expect(now.events[3].data.by.id).toBe(now.crew[0].id);
    expect((await copy("POST", `/queries/${now.openEventId}/push`, { typed: [7] })).status).toBe(201);
    expect((await copy("POST", `/jobs/${now.job.id}/surface`)).status).toBe(201);
    expect((await api("GET", "")).body.seq).toBe(before.seq);
  });

  it("keeps each debrief with its character", async () => {
    const { api, job, member } = await played();
    const { openEventId } = (await api("GET", "")).body;
    await api("POST", `/queries/${openEventId}/accept`);
    await api("POST", `/jobs/${job.id}/finish`);
    expect((await api("POST", `/jobs/${job.id}/debrief`, { members: [{ id: member, ap: [0], rep: [] }] })).status).toBe(201);
    const now = (await opener((await restore((await api("GET", "/backup")).body)).body.link)("GET", "")).body;
    expect(now.crew[0].id).not.toBe(member);
    expect(now.events.at(-1)).toMatchObject({ kind: "debrief", data: { members: [{ id: now.crew[0].id, name: "Reyes" }] } });
  });

  it("is only for the solo list, and nothing but a sound backup is taken", async () => {
    const { api } = await played();
    const file = (await api("GET", "/backup")).body;
    expect((await restore(file, {})).status).toBe(401);
    expect((await restore(file, { cookie: "__Host-ts_session=other-session" })).status).toBe(403);
    const html = { type: "doc", content: [{ type: "script", content: [] }] };
    for (const bad of [{}, { name: "Siege" }, { ...file, survival: 13 }, { ...file, name: "" }, { ...file, events: file.events.slice(1) }, { ...file, events: [{ ...file.events[0], kind: "hack" }] }, { ...file, openEventId: "e1" }, { ...file, notes: [{ afterSeq: 1, content: html }] }, { ...file, crew: [7] }, { ...file, items: [{ list: "cast" }] }]) {
      expect((await restore(bad)).status, JSON.stringify(bad).slice(0, 80)).toBe(400);
    }
  });
});
