import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { env, exports } from "cloudflare:workers";
import { setRandomSource } from "../src/rolls";
import { hashToken } from "../src/tokens";

const ORIGIN = "https://terminal-state.test";

async function call(method: string, path: string, headers: Record<string, string>, body?: object) {
  const res = await exports.default.fetch(`${ORIGIN}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
}
beforeAll(async () => {
  await env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken("scenario-session"), "solo@example.com", Date.now() + 3_600_000).run();
});
afterEach(() => setRandomSource(null));

async function adventure() {
  const made = await call("POST", "/api/solo", { cookie: "__Host-ts_session=scenario-session" }, { name: "Siege" });
  const token = new URL(made.body.link).hash.replace("#adventure=", "");
  return (method: string, path: string, body?: object) => call(method, `/api/solo${path}`, { "x-link-token": token }, body);
}

describe("held secrets (p.34, 'hold them like job complications')", () => {
  it("holds several, out of the story until each surfaces", async () => {
    const api = await adventure();
    const one = (await api("POST", "/aids", { kind: "secret", text: "The cab has a bomb" })).body.aid;
    await api("POST", "/aids", { kind: "secret", text: "The voice is a copy" });
    expect(one).toMatchObject({ kind: "secret", surfaced: false });
    expect((await api("GET", "/markdown")).body.markdown).not.toMatch(/bomb|copy|secret/i);
    const out = await api("POST", `/aids/${one.id}/surface`);
    expect(out).toMatchObject({ status: 201, body: { event: { kind: "secret", data: { text: "The cab has a bomb" } }, aid: { surfaced: true } } });
    const { markdown } = (await api("GET", "/markdown")).body;
    expect(markdown).toContain("> **A secret surfaces.** The cab has a bomb");
    expect(markdown).not.toContain("copy");
    expect((await api("POST", `/aids/${one.id}/surface`)).status).toBe(409);
    expect((await api("PATCH", `/aids/${one.id}`, { text: "x" })).status).toBe(409);
    expect((await api("GET", "")).body.aids).toHaveLength(2);
  });
});

describe("tracks", () => {
  // Heat Meter: twelve steps (p.36). Trust Track: -3 to +3.
  it.each([["Heat Meter", 1, 12, 1], ["Trust Track", -3, 3, 0], ["Corpsec Escalation Track", 1, 5, 1]])("%s runs from %i to %i and starts at %i", async (name, low, high, at) => {
    const api = await adventure();
    expect((await api("POST", "/aids", { kind: "track", name, low, high })).body.aid).toMatchObject({ name, low, high, at, notes: {} });
  });

  it("tells a step in the story with the player's note, and keeps to its ends", async () => {
    const api = await adventure();
    const { id } = (await api("POST", "/aids", { kind: "track", name: "Trust", low: -3, high: 3 })).body.aid;
    expect((await api("PATCH", `/aids/${id}`, { notes: { "-2": " It locks the doors " } })).body).toEqual({ aid: expect.objectContaining({ notes: { "-2": "It locks the doors" }, at: 0 }) });
    expect((await api("PATCH", `/aids/${id}`, { at: -2 })).body).toMatchObject({ aid: { at: -2 }, event: { kind: "track", data: { name: "Trust", from: 0, to: -2, note: "It locks the doors" } } });
    for (const bad of [{ at: -4 }, { at: 1.5 }, { notes: { "9": "x" } }, { notes: { "01": "x" } }, { notes: [] }]) expect((await api("PATCH", `/aids/${id}`, bad)).status).toBe(400);
    const { markdown } = (await api("GET", "/markdown")).body;
    expect(markdown).toContain("> **Trust, 0 to -2.** It locks the doors");
    expect(markdown).toContain("## Tracks\n\n- Trust: -2 (-3 to 3)");
    expect((await api("PATCH", `/aids/${id}`, { notes: { "-2": "" } })).body.aid.notes).toEqual({});
  });

  it("refuses a range that is not one, and another adventure's track", async () => {
    const api = await adventure();
    for (const [low, high] of [[3, 3], [5, 1], [0, 41], [0.5, 3], [-100, -90]]) expect((await api("POST", "/aids", { kind: "track", name: "T", low, high })).status).toBe(400);
    expect((await api("POST", "/aids", { kind: "clock", name: "T" })).status).toBe(400);
    const { id } = (await api("POST", "/aids", { kind: "track", name: "T", low: 1, high: 5 })).body.aid;
    const other = await adventure();
    for (const [method, path] of [["PATCH", `/aids/${id}`], ["DELETE", `/aids/${id}`], ["POST", `/aids/${id}/surface`]]) expect((await other(method, path, { at: 2 })).status).toBe(404);
    expect((await api("DELETE", `/aids/${id}`)).status).toBe(200);
    expect((await api("GET", "")).body.aids).toEqual([]);
  });
});

describe("rolls on a scenario's own tables", () => {
  it.each([["2d10", [4, 9], 13], ["d66", [6, 2], 62], ["2d6", [3, 3], 6], ["d8", [7], 7]])("%s", async (die, typed, total) => {
    const api = await adventure();
    expect((await api("POST", "/tables", { name: "Scavenger", die, typed })).body.event).toMatchObject({ kind: "table", data: { name: "Scavenger", total, typed: true } });
    expect((await api("GET", "/markdown")).body.markdown).toContain(`> **Scavenger: ${total}.** (D`);
  });

  it("rolls here when nothing is typed, and refuses other dice", async () => {
    const api = await adventure();
    const { dice, total } = (await api("POST", "/tables", { name: "Detainee", die: "2d6" })).body.event.data;
    expect(dice.map((d: any) => d.size)).toEqual([6, 6]);
    expect(total).toBe(dice[0].value + dice[1].value);
    for (const bad of [{ name: "T", die: "d20" }, { name: "", die: "d6" }, { name: "T", die: "d6", typed: [7] }]) expect((await api("POST", "/tables", bad)).status).toBe(400);
  });
});
