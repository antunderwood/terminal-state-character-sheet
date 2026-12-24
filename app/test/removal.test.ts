import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { env, exports } from "cloudflare:workers";
import { setRandomSource } from "../src/rolls";
import { hashToken } from "../src/tokens";

const SIGNED_IN = { cookie: "__Host-ts_session=removal-session" };
beforeAll(async () => {
  await env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken("removal-session"), "solo@example.com", Date.now() + 3_600_000).run();
});
afterEach(() => setRandomSource(null));

async function call(method: string, path: string, headers: Record<string, string>, body?: object) {
  const res = await exports.default.fetch(`https://terminal-state.test${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, body: JSON.parse(text) };
}
const opener = (link: string) => {
  const token = new URL(link).hash.replace("#adventure=", "");
  const api = (method: string, path = "", body?: object) => call(method, `/api/solo${path}`, { "x-link-token": token }, body);
  const id = async (...args: Parameters<typeof api>) => (await api(...args)).body.event.id as string;
  const look = async (what: object) => (await api("POST", "/removing", what)).body as { says: string[]; back: Record<string, { from: number; to: number }> };
  const remove = async (what: object) => (await api("POST", "/removals", what)).body.id as string;
  const now = async () => (await api("GET")).body;
  return { api, id, look, remove, now, token };
};
const adventure = async () => opener((await call("POST", "/api/solo", SIGNED_IN, { name: "Cold Storage" })).body.link);
const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const ASK = { confidence: "likely", meter: "survival" };
const said = (says: string[]) => says.join(" ");

describe("removing one entry", () => {
  it("takes it out of the page, the Markdown and the view-only link, keeps the writing after it, and puts it back as it was", async () => {
    const { api, id, look, remove, now } = await adventure();
    const query = await id("POST", "/queries", { ...ASK, question: "Is the vault open?", typed: [4] });
    await api("POST", `/queries/${query}/push`, { typed: [7] });
    await api("PUT", "/notes", { afterSeq: 2, content: doc("Rain on the glass."), rev: 0 });
    const { viewLink } = (await api("PUT", "/share", { on: true })).body;
    const view = () => call("GET", "/api/solo/view", { "x-link-token": new URL(viewLink).hash.replace("#view=", "") });
    const before = [await now(), (await api("GET", "/markdown")).body, (await view()).body];

    expect(said((await look({ id: query })).says)).toMatch(/What you wrote after it stays.*ask the same thing again/);
    expect((await now()).removed).toEqual([]); // looking changes nothing
    const gone = await remove({ id: query });
    const after = await now();
    expect(after.events.map((e: any) => [e.kind, e.data])).toEqual([["removed", {}], ["removed", {}]]); // its push goes with it
    expect(after.removed).toMatchObject([{ id: gone, event: { kind: "query", data: { question: "Is the vault open?" } } }]);
    for (const text of [(await api("GET", "/markdown")).text, (await view()).text]) {
      expect(text).toContain("Rain on the glass.");
      expect(text).not.toContain("vault");
    }
    expect((await api("POST", "/removals", { id: query })).status).toBe(404);

    expect((await api("POST", `/removals/${gone}/restore`)).body).toEqual({ kept: [] });
    expect([await now(), (await api("GET", "/markdown")).body, (await view()).body]).toEqual(before);
    expect((await api("POST", `/removals/${gone}/restore`)).status).toBe(404);
  });

  it("lets a question be asked again, and a search be rolled again", async () => {
    const { api, id, remove } = await adventure();
    const query = await id("POST", "/queries", { ...ASK, question: "Is it raining?", typed: [9] });
    expect((await api("POST", "/queries", { ...ASK, question: "Is it raining?", typed: [9] })).status).toBe(409);
    await remove({ id: query });
    expect((await api("POST", "/queries", { ...ASK, question: "Is it raining?", typed: [9] })).status).toBe(201);
    const search = await id("POST", "/keywords", { question: "What is it?" });
    const again = await id("POST", `/keywords/${search}/again`);
    await remove({ id: again });
    expect((await api("POST", `/keywords/${search}/again`)).status).toBe(201);
  });

  it("frees an answer still waiting, which waits again once it is back", async () => {
    const { api, id, look, remove, now } = await adventure();
    const open = await id("POST", "/queries", { ...ASK, question: "Is it locked?", typed: [3] });
    expect(said((await look({ id: open })).says)).toContain("still waiting");
    const gone = await remove({ id: open });
    expect((await now()).openEventId).toBeNull();
    const other = await id("POST", "/queries", { ...ASK, question: "Is it dark?", typed: [3] });
    expect((await api("POST", `/removals/${gone}/restore`)).status).toBe(409);
    await api("POST", `/queries/${other}/accept`);
    expect((await api("POST", `/removals/${gone}/restore`)).status).toBe(200);
    expect((await now()).openEventId).toBe(open);
    expect((await api("POST", `/queries/${open}/accept`)).status).toBe(201);
  });

  it("asks for the Check again, and opens a closed scene again", async () => {
    const { api, id, look, remove } = await adventure();
    await api("POST", "/scenes", { title: "The dock" });
    const check = { ...ASK, question: "Does it start as I expect?", check: true, typed: [8] };
    const checked = await id("POST", "/queries", check);
    expect((await api("POST", "/queries", check)).status).toBe(409);
    expect(said((await look({ id: checked })).says)).toContain("need its Check again");
    await remove({ id: checked });
    expect((await api("POST", "/queries", check)).status).toBe(201);
    const closed = await id("POST", "/closes", {});
    expect(said((await look({ id: closed })).says)).toContain("open again");
    await remove({ id: closed });
    expect((await api("POST", "/closes", {})).status).toBe(201);
  });
});

describe("the numbers an entry changed", () => {
  it("stay unless asked, and go back when asked", async () => {
    for (const putBack of [false, true]) {
      const { api, id, look, remove, now } = await adventure();
      await api("PUT", "/meters", { survival: 3 });
      const query = await id("POST", "/queries", { ...ASK, question: "Does it hold?", typed: [4] });
      await api("POST", `/queries/${query}/push`, { typed: [1] }); // a pushed 1 raises the meter (p.4)
      expect((await look({ id: query })).back).toEqual({ survival: { from: 3, to: 4 } });
      const gone = await remove({ id: query, putBack });
      expect((await now()).survival).toBe(putBack ? 3 : 4);
      expect((await api("POST", `/removals/${gone}/restore`)).body.kept).toEqual([]);
      expect((await now()).survival).toBe(4);
    }
  });

  it("are left alone, with the reason, when something changed them since", async () => {
    const { api, id, look, remove, now } = await adventure();
    const first = await id("PUT", "/meters", { survival: 2 });
    const second = await id("PUT", "/meters", { survival: 5 });
    const plan = await look({ id: first });
    expect(plan.back).toEqual({});
    expect(said(plan.says)).toContain("Survival stays at 5. It has changed again since");
    // The later change still counts after its own entry is gone.
    await remove({ id: second });
    expect((await look({ id: first })).back).toEqual({});
    await remove({ id: first, putBack: true });
    expect((await now()).survival).toBe(5);
  });

  it("are left alone when they moved before the entry came back", async () => {
    const { api, id, remove, now } = await adventure();
    const moved = await id("PUT", "/edge", { edge: 2 });
    const gone = await remove({ id: moved, putBack: true });
    expect((await now()).edge).toBe(0);
    await api("PUT", "/edge", { edge: 5 });
    expect((await api("POST", `/removals/${gone}/restore`)).body.kept).toEqual(["System Edge stays at 5"]);
    expect((await now()).edge).toBe(5);
  });

  it("go back for Style and for a sector's levels, but not on the sheet", async () => {
    const { api, id, look, remove, now } = await adventure();
    await api("PUT", "/meters", { surveillance: 4 });
    const { id: member } = (await api("POST", "/crew", { sheet: { _v: 1, name: "Reyes", st0: true, st1: true } })).body;
    const styled = await id("POST", `/crew/${member}/style`);
    const plan = await look({ id: styled });
    expect(plan.back).toEqual({ edge: { from: 0, to: 1 } });
    expect(said(plan.says)).toContain("Character sheets stay as they are");
    await remove({ id: styled, putBack: true });
    expect(await now()).toMatchObject({ edge: 0, crew: [{ style: 1 }] });
    const job = (await api("POST", "/jobs", { typed: [2, 1, 4, 5, 6, 2, 8] })).body.job.id;
    const taken = await id("POST", `/jobs/${job}/take`, { typed: [7], meters: true });
    expect((await look({ id: taken })).back.surveillance).toEqual({ from: 4, to: 1 });
  });

  it("go back for Style spent on a sheet roll", async () => {
    const { api, look, now, token } = await adventure();
    const { id: member } = (await api("POST", "/crew", { sheet: { _v: 1, name: "Reyes", body: "D8", melee: "D8", st0: true } })).body;
    const headers = { "x-link-token": token, "x-character": member };
    setRandomSource(() => 0.3);
    const rolled = await call("POST", "/api/rolls", headers, { label: "MELEE", dice: [8, 8], modifier: 0, attribute: "body", styleSpent: 1 });
    expect(rolled.status, rolled.text).toBe(201);
    const { events } = await now();
    expect(events[0].kind).toBe("roll");
    expect((await look({ id: events[0].id })).back).toEqual({ edge: { from: 0, to: 1 } });
  });

  it("let an armed system off a spend that only the removed Check led to", async () => {
    const { api, id, remove, now } = await adventure();
    await api("PUT", "/edge", { edge: 3 });
    await api("POST", "/scenes", { title: "The dock" });
    const check = await id("POST", "/queries", { ...ASK, question: "As expected?", check: true, typed: [8] });
    expect((await now()).spendDue).toBe(true);
    const gone = await remove({ id: check });
    expect((await now()).spendDue).toBe(false);
    await api("POST", `/removals/${gone}/restore`);
    expect((await now()).spendDue).toBe(true);
  });
});

describe("what an entry did elsewhere", () => {
  it("stays: a job goes on without its entries, and its lie stays held", async () => {
    const { api, id, look, remove, now } = await adventure();
    const { event, job } = (await api("POST", "/jobs", { typed: [2, 1, 4, 5, 6, 2, 8] })).body;
    const taken = await id("POST", `/jobs/${job.id}/take`, { typed: [7], meters: true });
    const before = (await now()).job;
    expect(said((await look({ id: event.id })).says)).toContain("The job stays as the Job panel shows it");
    await remove({ id: event.id });
    expect((await now()).job).toEqual(before);
    expect((await api("GET", "/markdown")).body.markdown).toContain("Meters set for the job"); // the offer that names the place is gone
    await remove({ id: taken });
    expect((await now()).job).toEqual(before);
    expect((await api("POST", `/jobs/${job.id}/finish`)).status).toBe(201);
  });

  it("stays for a track and a secret", async () => {
    const { api, look, now } = await adventure();
    const track = (await api("POST", "/aids", { kind: "track", name: "Heat", low: 1, high: 3 })).body.aid.id;
    const step = (await api("PATCH", `/aids/${track}`, { at: 2 })).body.event.id;
    expect(said((await look({ id: step })).says)).toContain("The track stays where it is");
    const secret = (await api("POST", "/aids", { kind: "secret", text: "A bomb" })).body.aid.id;
    const out = (await api("POST", `/aids/${secret}/surface`)).body.event.id;
    expect(said((await look({ id: out })).says)).toContain("counts as out");
    await api("POST", "/removals", { id: out });
    expect((await now()).aids).toMatchObject([{ at: 2 }, { surfaced: true }]);
  });
});

describe("removing a scene or writing", () => {
  async function twoScenes() {
    const a = await adventure();
    await a.api("PUT", "/meters", { survival: 1 });
    const dock = await a.id("POST", "/scenes", { title: "The dock" }); // 2
    await a.api("PUT", "/notes", { afterSeq: 2, content: doc("Crates and gulls."), rev: 0 });
    await a.api("PUT", "/meters", { survival: 4 });
    await a.api("POST", "/closes", {});
    const van = await a.id("POST", "/scenes", { title: "The van" }); // 5
    await a.api("PUT", "/notes", { afterSeq: 5, content: doc("Engine running."), rev: 0 });
    return { ...a, dock, van };
  }

  it("takes everything up to the next scene, which is then counted anew", async () => {
    const { api, look, remove, now, dock } = await twoScenes();
    const before = (await api("GET", "/markdown")).body.markdown;
    const plan = await look({ id: dock });
    expect(plan.says[0]).toBe("The whole scene goes, with 2 entries and 1 piece of writing.");
    expect(plan.back).toEqual({ survival: { from: 1, to: 4 } });
    const gone = await remove({ id: dock, putBack: true });
    const { markdown } = (await api("GET", "/markdown")).body;
    expect(markdown).toContain("## Scene 1: The van\n\nEngine running.");
    expect(markdown).not.toMatch(/dock|gulls|closes/);
    expect((await now()).survival).toBe(1);
    await api("POST", `/removals/${gone}/restore`);
    expect((await api("GET", "/markdown")).body.markdown).toBe(before);
  });

  it("the last scene leaves the one before it as the scene being played, and what is written since is kept", async () => {
    const { api, remove, now, van } = await twoScenes();
    const gone = await remove({ id: van });
    expect((await api("POST", "/closes", {})).body.error).toBe("This scene is closed");
    await api("PUT", "/notes", { afterSeq: 5, content: doc("On foot instead."), rev: 0 });
    await api("POST", `/removals/${gone}/restore`);
    expect((await now()).notes.at(-1).content.content.map((p: any) => p.content[0].text)).toEqual(["Engine running.", "On foot instead."]);
  });

  it("takes one piece of writing alone, and refuses what is not there", async () => {
    const { api, remove, now } = await twoScenes();
    const gone = await remove({ note: 2 });
    expect((await now()).notes.map((n: any) => n.afterSeq)).toEqual([5]);
    expect((await now()).removed).toEqual([{ id: gone, note: doc("Crates and gulls.") }]);
    expect((await api("POST", "/removals", { note: 2 })).status).toBe(404);
    expect((await api("POST", "/removals", {})).status).toBe(400);
    await api("POST", `/removals/${gone}/restore`);
    expect((await now()).notes).toHaveLength(2);
  });

  it("belongs to one adventure", async () => {
    const { dock, remove } = await twoScenes();
    const other = await adventure();
    expect((await other.api("POST", "/removals", { id: dock })).status).toBe(404);
    const gone = await remove({ id: dock });
    expect((await other.api("POST", `/removals/${gone}/restore`)).status).toBe(404);
  });

  it("is kept in a backup, and can be put back in the copy", async () => {
    const { api, remove, dock } = await twoScenes();
    const before = (await api("GET", "/markdown")).body.markdown;
    await remove({ note: 5 });
    await remove({ id: dock, putBack: true });
    const file = (await api("GET", "/backup")).body;
    const made = await call("POST", "/api/solo/restore", SIGNED_IN, file);
    expect(made.status).toBe(201);
    const copy = opener(made.body.link);
    expect((await copy.api("GET", "/backup")).body).toEqual(file);
    expect((await copy.api("GET", "/markdown")).text).not.toContain("gulls");
    for (const { id } of (await copy.now()).removed) expect((await copy.api("POST", `/removals/${id}/restore`)).status).toBe(200);
    expect((await copy.api("GET", "/markdown")).body.markdown).toBe(before);
    // A file made before anything could be removed still opens, and a broken one does not.
    const { removals, ...old } = (await (await twoScenes()).api("GET", "/backup")).body;
    expect((await call("POST", "/api/solo/restore", SIGNED_IN, old)).status).toBe(201);
    expect((await call("POST", "/api/solo/restore", SIGNED_IN, { ...file, removals: [] })).status).toBe(400);
  });
});
