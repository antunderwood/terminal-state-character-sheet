import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { env, exports } from "cloudflare:workers";
import { setRandomSource } from "../src/rolls";
import { hashToken } from "../src/tokens";

// Rolling a solo roll again (ADR 0014). Page numbers are the printed ones in PROXIE Alpha v2.
const SIGNED_IN = { cookie: "__Host-ts_session=reroll-session" };
beforeAll(async () => {
  await env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken("reroll-session"), "solo@example.com", Date.now() + 3_600_000).run();
});
afterEach(() => setRandomSource(null));
// Each entry is the face wanted on a die of the given size.
function fixed(...faces: [value: number, size: number][]) {
  let i = 0;
  setRandomSource(() => (faces[i][0] - 0.5) / faces[i++][1]);
}

async function call(method: string, path: string, headers: Record<string, string>, body?: object) {
  const res = await exports.default.fetch(`https://terminal-state.test${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
}
async function adventure(meters?: object) {
  const token = new URL((await call("POST", "/api/solo", SIGNED_IN, { name: "Hollows" })).body.link).hash.replace("#adventure=", "");
  const api = (method: string, path = "", body?: object) => call(method, `/api/solo${path}`, { "x-link-token": token }, body);
  if (meters) await api("PUT", "/meters", meters);
  // Everything the player sees except what a sheet's version number and the offer itself say.
  const now = async () => {
    const { reroll, crew, ...rest } = (await api("GET")).body;
    return { ...rest, crew: crew.map(({ rev, ...c }: any) => c) };
  };
  const member = async (style: number) => (await api("POST", "/crew", { sheet: { _v: 1, name: "Reyes", ...Object.fromEntries([...Array(style).keys()].map((i) => [`st${i}`, true])) } })).body.id as string;
  const sheet = (id: string) => (method: string, path: string, body?: object) => call(method, path, { "x-link-token": token, "x-character": id }, body);
  return { api, now, member, sheet };
}
const ASK = { question: "Is the vault open?", confidence: "likely", meter: "survival" };
const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

describe("rerolling a PROXIE roll", () => {
  it("gives back the Style and takes back the Edge, then rolls without the Style unless told to spend it again", async () => {
    const { api, now, member } = await adventure();
    const by = await member(2);
    const asked = await api("POST", "/queries", { ...ASK, confidence: "even", by, styled: true, typed: [5] });
    expect(asked.body.crew[0].style).toBe(1);
    expect(asked.body.reroll).toMatchObject({ style: 1, sizes: [12], plainSizes: [10], says: ["System Edge goes from 1 back to 0.", "Reyes gets back the 1 Style spent."] });

    const plain = await api("POST", "/reroll", { typed: [7] });
    expect(plain.status).toBe(201);
    expect(plain.body.event).toMatchObject({ seq: 1, data: { confidence: "even", answer: "yes", dice: [{ size: 10, value: 7 }] } });
    let after = await now();
    expect([after.events.length, after.edge, after.crew[0].style]).toEqual([1, 0, 2]);

    const { api: api2, member: member2, now: now2 } = await adventure();
    await api2("POST", "/queries", { ...ASK, by: await member2(1), styled: true, typed: [5, 3] }); // Likely and 1 Style is Near Certain: 2D12
    expect((await api2("POST", "/reroll", { style: true, typed: [9, 2] })).body.event.data).toMatchObject({ styled: true, answer: "yes" });
    after = await now2();
    expect([after.events.length, after.edge, after.crew[0].style]).toEqual([1, 1, 0]);
  });

  it("takes back Style gained for a maximum roll (p.5)", async () => {
    const { api, now, member } = await adventure();
    const by = await member(1);
    expect((await api("POST", "/queries", { ...ASK, by, typed: [12] })).body.crew[0].style).toBe(2);
    await api("POST", "/reroll", { typed: [8] });
    expect((await now()).crew[0].style).toBe(1);
  });

  it("of a push lowers the meter it raised, and pushes the same question again", async () => {
    const { api, now } = await adventure({ survival: 1 });
    const { id } = (await api("POST", "/queries", { ...ASK, typed: [4] })).body.event;
    fixed([1, 10], [3, 10]); // a pushed 1 raises the meter (p.4), and 1 is under it, so a twist fires (p.9)
    const pushed = (await api("POST", `/queries/${id}/push`)).body;
    expect([pushed.survival, pushed.reroll.says]).toEqual([2, ["Survival goes from 2 back to 1.", "Its twist goes too."]]);
    fixed([8, 10]);
    expect((await api("POST", "/reroll")).body.event).toMatchObject({ kind: "push", data: { queryId: id, answer: "yes", twist: null } });
    const after = await now();
    expect([after.survival, after.openEventId, after.events.map((e: any) => e.kind)]).toEqual([1, null, ["meters", "query", "push"]]);
  });

  it("of an accepted NO starts from the question, and keeps what was written after both", async () => {
    const { api, now } = await adventure();
    const { id } = (await api("POST", "/queries", { ...ASK, typed: [4] })).body.event;
    await api("PUT", "/notes", { afterSeq: 1, content: doc("Rain."), rev: 0 });
    await api("POST", `/queries/${id}/accept`);
    await api("PUT", "/notes", { afterSeq: 2, content: doc("It stays shut."), rev: 0 });
    expect((await api("POST", "/reroll", { typed: [9] })).body.event).toMatchObject({ seq: 1, kind: "query", data: { answer: "yes" } });
    const after = await now();
    expect(after.events).toHaveLength(1);
    expect(after.notes).toEqual([{ afterSeq: 1, rev: 2, content: { type: "doc", content: [...doc("Rain.").content, ...doc("It stays shut.").content] } }]);
  });

  it("keeps the scene's Check, and what an armed system owes after it", async () => {
    const { api, now } = await adventure();
    await api("PUT", "/edge", { edge: 3 });
    await api("POST", "/scenes", { title: "The dock" });
    await api("POST", "/queries", { ...ASK, check: true, typed: [9] });
    expect((await api("POST", "/reroll", { typed: [7] })).body).toMatchObject({ spendDue: true, event: { data: { check: true } } });
    const spent = await api("POST", "/spends", { context: "sprawl", typed: [5] });
    expect(spent.status).toBe(201);
    const again = await api("POST", "/reroll", { typed: [5] }); // the same die does the same again
    expect([again.body.event.data, again.body.edge]).toEqual([spent.body.event.data, spent.body.edge]);
    expect((await now()).events).toHaveLength(4);
  });

  it("covers jobs, lies, doctrines and tables, and leaves nothing behind twice", async () => {
    const { api, now } = await adventure();
    await api("POST", "/jobs", { typed: [1, 1, 1, 1, 1, 1, 1] });
    const job = (await api("POST", "/reroll", { typed: [2, 2, 2, 2, 2, 2, 2] })).body.job;
    expect(job.offer.client.roll).toBe(2);
    await api("POST", `/jobs/${job.id}/take`, { meters: true, typed: [1] });
    const taken = await now();
    const lie = (await api("POST", "/reroll", { typed: [2] })).body;
    expect(lie.job.taken.lie.roll).toBe(2);
    expect(lie.items.map((i: any) => i.text)).toEqual(taken.items.map((i: any) => i.text));
    expect((await now()).surveillance).toBe(taken.surveillance);
    await api("POST", "/doctrines", { from: "street", typed: [1] });
    expect((await api("POST", "/reroll", { typed: [2] })).body.event.data.roll).toBe(2);
    await api("POST", "/tables", { name: "Loot", die: "2d6", typed: [1, 1] });
    expect((await api("POST", "/reroll", { typed: [6, 6] })).body.event.data.total).toBe(12);
    expect((await now()).events.map((e: any) => e.kind)).toEqual(["job", "take", "doctrine", "table"]);
  });

  it("is only for the newest roll, and changes nothing when refused", async () => {
    const { api, now } = await adventure();
    const refused = async (body?: object, status = 409) => {
      const before = await now();
      expect((await api("POST", "/reroll", body)).status).toBe(status);
      expect(await now()).toEqual(before);
    };
    await refused();
    await api("POST", "/queries", { ...ASK, typed: [9] });
    await refused({ typed: [13] }, 400);
    await api("PUT", "/meters", { survival: 2 });
    await refused(); // the meters have moved since
    await api("POST", "/keywords", { question: "What is it?" });
    await refused(); // a search has its own single reroll (p.7)
    const { id } = (await api("POST", "/queries", { ...ASK, question: "Is it loud?", typed: [9] })).body.event;
    await api("POST", "/removals", { id });
    await refused();
  });

  it("made twice at once happens once", async () => {
    const { api, now } = await adventure();
    await api("POST", "/queries", { ...ASK, typed: [9] });
    const both = await Promise.all([api("POST", "/reroll", { typed: [8] }), api("POST", "/reroll", { typed: [8] })]);
    expect(both.some((r) => r.status === 201)).toBe(true);
    expect((await now()).events).toHaveLength(1);
  });
});

describe("rerolling a sheet roll", () => {
  const MELEE = { label: "MELEE", dice: [8, 8], modifier: 0, attribute: "body" };

  it("changes the roll and its story entry in place, and takes back the Edge", async () => {
    const { api, now, member, sheet } = await adventure();
    const roller = sheet(await member(3));
    fixed([2, 8], [3, 8]);
    const rolled = (await roller("POST", "/api/rolls", { ...MELEE, styleSpent: 2 })).body;
    expect([rolled.systemEdge, (await now()).edge]).toEqual([2, 2]);
    expect((await api("GET")).body.reroll).toBeNull(); // rolled on the sheet, so rolled again there
    fixed([7, 8], [3, 8]);
    const plain = await roller("POST", `/api/rolls/${rolled.id}/reroll`, { style: false });
    expect(plain.body).toMatchObject({ id: rolled.id, result: { success: true } });
    expect(plain.body.request.styleSpent).toBeUndefined();
    let after = await now();
    expect([after.edge, after.events.length, after.events[0].data.outcome, after.events[0].data.edge]).toEqual([0, 1, "1 success", undefined]);

    setRandomSource(null);
    const styled = (await roller("POST", "/api/rolls", { ...MELEE, styleSpent: 1 })).body;
    expect((await roller("POST", `/api/rolls/${styled.id}/reroll`, { style: true })).body.systemEdge).toBe(1);
    expect((await now()).edge).toBe(1);
  });

  it("after a push makes only the push again", async () => {
    const { now, member, sheet } = await adventure();
    const roller = sheet(await member(0));
    fixed([2, 8], [3, 8]);
    const { id, result } = (await roller("POST", "/api/rolls", MELEE)).body;
    fixed([2, 8], [2, 8]);
    expect((await roller("POST", `/api/rolls/${id}/push`)).body.result.push.success).toBe(false);
    fixed([6, 8], [2, 8]);
    const again = (await roller("POST", `/api/rolls/${id}/reroll`)).body;
    expect(again.result.dice).toEqual(result.dice);
    expect(again.result.push).toMatchObject({ success: true, styleGained: 0 });
    expect(again.result.push.before).toEqual(result.dice);
    expect((await now()).events[0].data).toMatchObject({ outcome: "Failed", pushed: { outcome: "1 success" } });
  });

  it("is refused once the story has moved on, for another character, and in a group", async () => {
    const { api, member, sheet } = await adventure();
    const roller = sheet(await member(0));
    const { id } = (await roller("POST", "/api/rolls", MELEE)).body;
    expect((await sheet(await member(0))("POST", `/api/rolls/${id}/reroll`)).status).toBe(404);
    await api("POST", "/queries", { ...ASK, typed: [9] });
    expect((await roller("POST", `/api/rolls/${id}/reroll`)).status).toBe(409);

    const gm = { "x-link-token": new URL((await call("POST", "/api/campaigns", {}, { name: "Group" })).body.gmLink).hash.replace("#gm=", "") };
    const group = (await call("POST", "/api/rolls", gm, { label: "FREE", dice: [8], modifier: 0 })).body;
    expect((await call("POST", `/api/rolls/${group.id}/reroll`, gm)).status).toBe(403);
  });
});
