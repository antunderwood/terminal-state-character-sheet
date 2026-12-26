import { env, exports } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ACTIONS, SUBJECTS, TWISTS } from "../src/proxie-tables";
import { systemSpend } from "../src/proxie";
import { setRandomSource } from "../src/rolls";
import { hashToken } from "../src/tokens";

// Page numbers are the printed ones in PROXIE Alpha v2.
const ORIGIN = "https://terminal-state.test";

async function call(method: string, path: string, headers: Record<string, string>, body?: object) {
  const res = await exports.default.fetch(`${ORIGIN}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
}

// Each entry is the face wanted on a die of the given size.
function fixed(...faces: [value: number, size: number][]) {
  let i = 0;
  setRandomSource(() => {
    const [value, size] = faces[i++];
    return (value - 0.5) / size;
  });
}
afterEach(() => setRandomSource(null));

// A signed-in address from SOLO_EMAILS in vitest.config.ts. sign-in.test.ts covers signing in and the list.
const SIGNED_IN = { cookie: "__Host-ts_session=solo-session" };
beforeAll(async () => {
  await env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken("solo-session"), "solo@example.com", Date.now() + 3_600_000).run();
});

async function adventure(meters: { surveillance?: number; survival?: number } = {}) {
  const made = await call("POST", "/api/solo", SIGNED_IN, { name: "Hollows" });
  expect(made.status).toBe(201);
  const token = new URL(made.body.link).hash.replace("#adventure=", "");
  const api = (method: string, path: string, body?: object) => call(method, `/api/solo${path}`, { "x-link-token": token }, body);
  if (meters.surveillance || meters.survival) await api("PUT", "/meters", meters);
  let n = 0;
  const ask = (confidence: string, more: object = {}) => api("POST", "/queries", { question: `Question ${++n}?`, confidence, meter: "surveillance", ...more });
  return { api, ask, token };
}

describe("solo adventures", () => {
  it("need a name", async () => {
    expect((await call("POST", "/api/solo", SIGNED_IN, { name: " " })).status).toBe(400);
  });

  it("keep solo links and group links apart, and store no token", async () => {
    const { token, api } = await adventure();
    const group = await call("POST", "/api/campaigns", {}, { name: "Group" });
    const gm = new URL(group.body.gmLink).hash.replace("#gm=", "");
    expect((await call("GET", "/api/solo", { "x-link-token": gm })).status).toBe(401);
    expect((await call("GET", "/api/campaign", { "x-link-token": token })).status).toBe(401);
    const { results } = await env.DB.prepare("SELECT * FROM solo_adventure").all();
    expect(JSON.stringify(results)).not.toContain(token);
    expect(JSON.stringify((await api("GET", "")).body)).not.toContain(token);
  });

  it("never touch each other's events", async () => {
    const one = await adventure();
    const two = await adventure();
    fixed([3, 8]);
    const id = (await one.ask("unlikely")).body.event.id;
    expect((await two.api("POST", `/queries/${id}/accept`)).status).toBe(404);
    expect((await two.api("GET", "")).body.events).toEqual([]);
  });

  it("serve a page that holds none of the rulebook's table text", async () => {
    const res = await exports.default.fetch(`${ORIGIN}/solo`);
    const html = await res.text();
    expect(res.status).toBe(200);
    for (const twist of [...TWISTS.surveillance, ...TWISTS.survival]) expect(html).not.toContain(twist.name);
    expect(html).not.toContain("SCAPEGOAT");
    // The sheet's own setting words (core glossary), so both pages say the same.
    expect(html).toContain('["DMZ","DMZs?","A lawless neutral zone, free of direct hyper-corp control."]');
    expect(html).not.toContain("/* setting words */");
  });
});

describe("asking PROXIE", () => {
  it("p.4: 1 is NO AND, 2 to 5 NO, 6 to 9 YES, 10 and over YES AND", async () => {
    for (const [value, answer] of [[1, "no-and"], [2, "no"], [5, "no"], [6, "yes"], [9, "yes"], [10, "yes-and"], [11, "yes-and"]] as const) {
      const { ask } = await adventure();
      fixed([value, 12]);
      expect((await ask("likely")).body.event.data.answer, String(value)).toBe(answer);
    }
  });

  it("p.3: each confidence rolls its own die", async () => {
    for (const [confidence, sizes] of [["very-unlikely", [6]], ["unlikely", [8]], ["even", [10]], ["likely", [12]], ["near-certain", [12, 12]]] as const) {
      const { ask } = await adventure();
      const { data } = (await ask(confidence)).body.event;
      expect(data.dice.map((d: { size: number }) => d.size)).toEqual(sizes);
    }
  });

  it("p.4: Near Certain reads the higher die, so NO AND needs two 1s", async () => {
    const { ask } = await adventure();
    fixed([2, 12], [9, 12], [1, 12], [1, 12], [1, 12], [2, 12]);
    expect((await ask("near-certain")).body.event.data.answer).toBe("yes"); // the p.5 example
    expect((await ask("near-certain")).body.event.data.answer).toBe("no-and");
    expect((await ask("near-certain")).body.event.data.answer).toBe("no");
  });

  it("p.5: a maximum roll on any die gives 1 Style", async () => {
    for (const [confidence, faces] of [["very-unlikely", [[6, 6]]], ["unlikely", [[8, 8]]], ["even", [[10, 10]]], ["likely", [[12, 12]]], ["near-certain", [[3, 12], [12, 12]]]] as [string, [number, number][]][]) {
      const { ask } = await adventure();
      fixed(...faces);
      expect((await ask(confidence)).body.event.data.style, confidence).toBe(1);
    }
    const { ask } = await adventure();
    fixed([11, 12]);
    expect((await ask("likely")).body.event.data.style).toBe(0);
  });

  it("takes dice rolled at the table, and refuses a face the die does not have", async () => {
    const { ask } = await adventure();
    expect((await ask("even", { typed: [7] })).body.event.data).toMatchObject({ typed: true, answer: "yes" });
    for (const typed of [[11], [0], [2.5], [3, 4], [], "7"]) expect((await ask("even", { typed })).status).toBe(400);
  });

  it("p.2: the same question is refused, however it is typed, unless the situation changed", async () => {
    const { api } = await adventure();
    const ask = (question: string, more = {}) => api("POST", "/queries", { question, confidence: "even", meter: "survival", typed: [8], ...more });
    expect((await ask("Is the door open?")).status).toBe(201);
    expect(await ask("  is the DOOR open ")).toMatchObject({ status: 409, body: { repeated: true } });
    expect((await ask("Is the door open?", { changed: true })).status).toBe(201);
    expect((await ask("Is the window open?")).status).toBe(201);
  });

  it("p.21: a stranger's hostility is one die lower at surveillance 4 or more", async () => {
    const low = await adventure({ surveillance: 3 });
    fixed([9, 10]);
    expect((await low.ask("even", { stranger: true })).body.event.data.confidence).toBe("even");
    const high = await adventure({ surveillance: 4 });
    fixed([7, 8], [8, 12], [6, 6], [9, 10]);
    expect((await high.ask("even", { stranger: true })).body.event.data).toMatchObject({ confidence: "unlikely", judged: "even" });
    expect((await high.ask("near-certain", { stranger: true })).body.event.data.confidence).toBe("likely");
    expect((await high.ask("very-unlikely", { stranger: true })).body.event.data.confidence).toBe("very-unlikely");
    expect((await high.ask("even")).body.event.data.confidence).toBe("even");
  });

  it("refuses a bad request", async () => {
    const { ask, api } = await adventure();
    expect((await ask("certain")).status).toBe(400); // p.3: there is no die for certain
    expect((await ask("even", { meter: "luck" })).status).toBe(400);
    expect((await ask("even", { question: "  " })).status).toBe(400);
    expect((await api("PUT", "/meters", { survival: -1 })).status).toBe(400);
  });
});

describe("pushing PROXIE (p.4)", () => {
  it("p.5 permit example: Unlikely 3, pushed to a D6, a 1 is NO AND and surveillance +1", async () => {
    const { ask, api } = await adventure();
    fixed([3, 8], [1, 6]);
    const asked = await ask("unlikely");
    expect(asked.body).toMatchObject({ openEventId: asked.body.event.id, event: { data: { answer: "no", twist: null } } });
    const pushed = await api("POST", `/queries/${asked.body.event.id}/push`);
    expect(pushed.body).toMatchObject({ surveillance: 1, survival: 0, openEventId: null, event: { data: { answer: "no-and", raised: true, dice: [{ size: 6, value: 1 }] } } });
  });

  it("rolls one die lower, and a failure without a 1 is NO BUT with no Style", async () => {
    for (const [confidence, size] of [["likely", 10], ["even", 8], ["unlikely", 6]] as const) {
      const { ask, api } = await adventure();
      const { id } = (await ask(confidence, { typed: [2] })).body.event;
      const { data } = (await api("POST", `/queries/${id}/push`, { typed: [5] })).body.event;
      expect(data).toMatchObject({ answer: "no-but", style: 0, dice: [{ size, value: 5 }] });
    }
  });

  it("a push that succeeds is the new answer", async () => {
    const { ask, api } = await adventure();
    const { id } = (await ask("likely", { typed: [4] })).body.event;
    expect((await api("POST", `/queries/${id}/push`, { typed: [10] })).body.event.data).toMatchObject({ answer: "yes-and", style: 1 });
  });

  it("is allowed only on a NO, and never on Very Unlikely or Near Certain", async () => {
    const { ask, api } = await adventure();
    for (const [confidence, typed] of [["even", [6]], ["very-unlikely", [2]], ["near-certain", [2, 3]]] as const) {
      const asked = await ask(confidence, { typed });
      expect(asked.body.openEventId, confidence).toBeNull();
      expect((await api("POST", `/queries/${asked.body.event.id}/push`)).status).toBe(409);
    }
  });

  it("is allowed once, and not after the NO was accepted", async () => {
    const { ask, api } = await adventure();
    const first = (await ask("even", { typed: [3] })).body.event.id;
    expect((await ask("even")).status).toBe(409); // the open answer comes first
    await api("POST", `/queries/${first}/push`, { typed: [3] });
    expect((await api("POST", `/queries/${first}/push`)).status).toBe(409);
    const second = (await ask("even", { typed: [3] })).body.event.id;
    expect((await api("POST", `/queries/${second}/accept`)).status).toBe(201);
    expect((await api("POST", `/queries/${second}/push`)).status).toBe(409);
  });
});

describe("twists (pp.9 to 11)", () => {
  it("p.11 platform example: Likely 3 at surveillance 3 is NO with a twist, and a 5 is POSTED", async () => {
    const { ask, api } = await adventure({ surveillance: 3 });
    fixed([3, 12], [5, 10]);
    const { id } = (await ask("likely")).body.event;
    const accepted = await api("POST", `/queries/${id}/accept`);
    expect(accepted.body.event.data.twist).toMatchObject({ meter: "surveillance", roll: 5, name: "POSTED" });
  });

  it("fire at the meter or under it, not over it", async () => {
    const { ask, api } = await adventure({ surveillance: 3 });
    fixed([4, 12]);
    const { id } = (await ask("likely")).body.event;
    expect((await api("POST", `/queries/${id}/accept`)).body.event.data.twist).toBeNull();
  });

  it("need both Near Certain dice at or under the meter", async () => {
    const { ask } = await adventure({ surveillance: 3 });
    fixed([2, 12], [4, 12], [2, 12], [3, 12], [1, 10]);
    expect((await ask("near-certain")).body.event.data.twist).toBeNull();
    expect((await ask("near-certain")).body.event.data.twist.name).toBe("DRONE SHADOW");
  });

  it("come with a YES at meter 6", async () => {
    const { ask } = await adventure({ surveillance: 6 });
    fixed([6, 10], [10, 10]);
    expect((await ask("even")).body.event.data).toMatchObject({ answer: "yes", twist: { name: "NAMED" } });
  });

  it("are checked on the pushed die, against the meter before a pushed 1 raises it", async () => {
    const at0 = await adventure();
    fixed([3, 8], [1, 6]);
    const a = (await at0.ask("unlikely")).body.event.id;
    expect((await at0.api("POST", `/queries/${a}/push`)).body).toMatchObject({ surveillance: 1, event: { data: { twist: null } } });
    const at2 = await adventure({ surveillance: 2 });
    fixed([2, 8], [7, 8]); // the first die alone would have fired one
    const b = (await at2.ask("even")).body.event.id;
    expect((await at2.api("POST", `/queries/${b}/push`)).body.event.data).toMatchObject({ answer: "yes", twist: null });
  });

  it("use the higher meter when the question could be either", async () => {
    const { ask } = await adventure({ surveillance: 1, survival: 6 });
    fixed([6, 10], [1, 10]);
    expect((await ask("even", { meter: "higher" })).body.event.data).toMatchObject({ meter: "survival", twist: { name: "STRESS FRACTURE" } });
    fixed([6, 10]);
    expect((await ask("even")).body.event.data.twist).toBeNull(); // surveillance is 1
  });
});

describe("keyword search (pp.7 and 8)", () => {
  it("reads each D66 as row then column: 54 and 62 are RECRUIT / SCAPEGOAT", async () => {
    const { api } = await adventure();
    fixed([5, 6], [4, 6], [6, 6], [2, 6]);
    const { data } = (await api("POST", "/keywords", { question: "What does the fixer want?" })).body.event;
    expect([data.action.word, data.subject.word]).toEqual(["RECRUIT", "SCAPEGOAT"]);
  });

  it("can be repeated once only, by any route", async () => {
    const { api } = await adventure();
    const first = (await api("POST", "/keywords", { question: "Why?" })).body.event.id;
    const again = await api("POST", `/keywords/${first}/again`);
    expect(again.status).toBe(201);
    expect((await api("POST", `/keywords/${first}/again`)).status).toBe(409);
    expect((await api("POST", `/keywords/${again.body.event.id}/again`)).status).toBe(409);
    expect((await api("POST", "/keywords", { question: "why" })).status).toBe(409);
  });

  it("has every word of the printed tables", () => {
    expect(ACTIONS.flat().join(" ")).toBe(
      "ACQUIRE ARCHIVE AUDIT BAIT BARTER BETRAY BURN CONCEAL CORRUPT DECRYPT DEFECT ERASE ESCALATE EXPOSE EXTRACT FORGE HARVEST HUNT INFECT LEVERAGE LIQUIDATE MIRROR OUTSOURCE OVERWRITE PURGE QUARANTINE RANSOM RECRUIT REROUTE SABOTAGE SALVAGE SHELTER SILENCE SUNSET SURVEIL TERMINATE",
    );
    expect(SUBJECTS.flat().join(" ")).toBe(
      "ALIBI BLACKOUT BLUEPRINT BODY CARGO CHECKPOINT CLINIC CONTRACT CURFEW DEFECTOR EVIDENCE EXECUTIVE FUGITIVE HEIR HOSTAGE IDENTITY IMPOSTOR INFORMANT KEYCODE LEASE LIABILITY MANIFEST MEMORY ORPHAN PATRON PAYLOAD PERMIT PROTOTYPE QUOTA RUMOR SAFEHOUSE SCAPEGOAT SECRET SHIPMENT SIGNAL WITNESS",
    );
    expect([ACTIONS, SUBJECTS].every((t) => t.length === 6 && t.every((r) => r.length === 6))).toBe(true);
    expect(TWISTS.surveillance.map((t) => t.name).join(", ")).toBe("DRONE SHADOW, SPOT SCAN, DEAD AIR, ALGORITHMIC FLAG, POSTED, CAPTURED, HANDSHAKE, CLOCKED, REVOKED, NAMED");
    expect(TWISTS.survival.map((t) => t.name).join(", ")).toBe("STRESS FRACTURE, THE METER RUNS, OLD WOUND, THE WEATHER TURNS, BROWNOUT, PRIOR TENANTS, BAD BATCH, RUNNING ON FUMES, NO WAY BACK, THE HAVE-NOTS");
  });
});

describe("the log", () => {
  it("keeps everything in order, with the meters it led to", async () => {
    const { ask, api } = await adventure({ survival: 2 });
    const { id } = (await ask("even", { typed: [3] })).body.event;
    await api("POST", `/queries/${id}/push`, { typed: [1] });
    const { body } = await api("GET", "");
    expect(body).toMatchObject({ name: "Hollows", surveillance: 1, survival: 2, openEventId: null });
    expect(body.events.map((e: { kind: string; seq: number }) => [e.seq, e.kind])).toEqual([[1, "meters"], [2, "query"], [3, "push"]]);
  });

  it("lets only one of two answers at once through", async () => {
    const { ask, api } = await adventure();
    const { id } = (await ask("even", { typed: [3] })).body.event;
    const both = await Promise.all([api("POST", `/queries/${id}/push`), api("POST", `/queries/${id}/accept`)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  });
});

// A sheet with the given Style, as the sheet itself saves it.
const sheetWith = (name: string, style: number, more: object = {}) => ({ _v: 1, name, co: "Ghost", pr: "Courier", hp: "5", rs: "4", rst0: true, fw: "5", ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`st${i}`, i < style])), ...more });

async function crewed(...styles: number[]) {
  const game = await adventure();
  const ids: string[] = [];
  for (const [i, style] of styles.entries()) ids.push((await game.api("POST", "/crew", { sheet: sheetWith(`Runner ${i + 1}`, style) })).body.id);
  const as = (id: string, method: string, path: string, body?: object) => call(method, path, { "x-link-token": game.token, "x-character": id }, body);
  const state = async () => (await game.api("GET", "")).body;
  return { ...game, ids, as, state };
}

describe("styled questions (p.5)", () => {
  it("the printed example: Unlikely steps up to a D10, a 9 is YES, and 1 Style becomes 1 Edge", async () => {
    const { ask, ids, state } = await crewed(2);
    fixed([9, 10]);
    const { body } = await ask("unlikely", { by: ids[0], styled: true });
    expect(body.event.data).toMatchObject({ dice: [{ size: 10, value: 9 }], answer: "yes", style: 0, by: { name: "Runner 1" } });
    expect(body).toMatchObject({ edge: 1, crew: [{ style: 1 }] });
    expect((await state()).crew[0].style).toBe(1);
  });

  it("cannot be pushed", async () => {
    const { ask, api, ids } = await crewed(1);
    fixed([3, 10]);
    const { body } = await ask("unlikely", { by: ids[0], styled: true });
    expect(body.openEventId).toBeNull();
    expect((await api("POST", `/queries/${body.event.id}/push`)).status).toBe(409);
  });

  it("are refused above Near Certain, and without a Style to spend", async () => {
    const { ask, ids, state } = await crewed(0, 1);
    expect((await ask("near-certain", { by: ids[1], styled: true })).status).toBe(400);
    expect((await ask("even", { by: ids[0], styled: true })).status).toBe(409);
    expect((await ask("even", { styled: true })).status).toBe(400); // who spends it?
    expect(await state()).toMatchObject({ edge: 0, seq: 0 });
  });

  it("a stranger's step down comes first, then the step up", async () => {
    const { ask, api, ids } = await crewed(1);
    await api("PUT", "/meters", { surveillance: 4 });
    fixed([12, 12], [12, 12]);
    expect((await ask("near-certain", { by: ids[0], styled: true, stranger: true })).body.event.data.confidence).toBe("near-certain");
  });

  it("a maximum roll pays 1 Style to whoever asked, pushed or not", async () => {
    const { ask, api, ids, state } = await crewed(0, 10);
    fixed([10, 10], [3, 10], [8, 8], [10, 10]);
    await ask("even", { by: ids[0] });
    const { id } = (await ask("even", { by: ids[0] })).body.event;
    await api("POST", `/queries/${id}/push`);
    await ask("even", { by: ids[1] }); // the sheet holds 10 at most
    expect((await state()).crew.map((c: { style: number }) => c.style)).toEqual([2, 10]);
  });

  it("without a crew in the app, still count the Edge", async () => {
    const { ask } = await adventure();
    fixed([7, 12]);
    expect((await ask("even", { styled: true })).body.edge).toBe(1);
  });
});

describe("system Edge (pp.11 to 13)", () => {
  it("the printed ledger: 2 Edge plus 1 Style arms it, then a 4 on Sprawl costs 3 and leaves 0", async () => {
    const { api, ask, ids } = await crewed(1);
    await api("PUT", "/edge", { edge: 2 });
    await api("POST", "/scenes", { title: "The dock" });
    fixed([7, 10], [4, 10]);
    expect((await api("POST", `/crew/${ids[0]}/style`)).body).toMatchObject({ edge: 3, spendDue: false });
    expect((await ask("even", { check: true })).body.spendDue).toBe(true);
    expect((await ask("even")).status).toBe(409);
    expect((await api("POST", "/scenes", { title: "Next" })).status).toBe(409);
    const spent = await api("POST", "/spends", { context: "sprawl" });
    expect(spent.body).toMatchObject({ edge: 0, spendDue: false, event: { data: { name: "ENVIRONMENTAL HAZARD", cost: 3 } } });
    expect((await api("POST", "/spends", { context: "sprawl" })).status).toBe(409);
  });

  it("holds below 3", async () => {
    const { api, ask } = await adventure();
    await api("PUT", "/edge", { edge: 2 });
    await api("POST", "/scenes", { title: "The dock" });
    fixed([7, 10]);
    expect((await ask("even", { check: true })).body.spendDue).toBe(false);
  });

  it("p.18: a twist fired by the Check is the scene-start spend, and each later twist brings one", async () => {
    const { api, ask } = await adventure({ surveillance: 7 });
    await api("PUT", "/edge", { edge: 9 });
    await api("POST", "/scenes", { title: "The dock" });
    fixed([7, 10], [5, 10], [9, 10], [7, 10], [2, 10], [1, 10], [4, 13]); // the last is the encounter card
    expect((await ask("even", { check: true })).body).toMatchObject({ edge: 9, spendDue: false, event: { data: { twist: { name: "POSTED" }, twistSpends: true } } });
    expect((await api("POST", "/spends", { context: "sprawl" })).status).toBe(409);
    expect((await ask("even")).body.spendDue).toBe(false); // no twist, no spend
    expect((await ask("even")).body.spendDue).toBe(true);
    expect((await api("POST", "/spends", { context: "sprawl" })).body).toMatchObject({ edge: 8, spendDue: false });
  });

  it.each(["accept", "push"])("p.18: the same when the Check is settled by %s", async (how) => {
    const { api, ask } = await adventure({ surveillance: 3 });
    await api("PUT", "/edge", { edge: 3 });
    await api("POST", "/scenes", { title: "The dock" });
    fixed([3, 10], ...(how === "push" ? ([[2, 8]] as [number, number][]) : []), [5, 10]);
    const { body } = await ask("even", { check: true });
    expect(body.event.data.twistSpends).toBeUndefined();
    expect((await api("POST", `/queries/${body.event.id}/${how}`)).body).toMatchObject({ edge: 3, spendDue: false, event: { data: { twist: { name: "POSTED" }, twistSpends: true } } });
  });

  it("p.18: below 3, a twist fired by the Check is only a twist", async () => {
    const { api, ask } = await adventure({ surveillance: 7 });
    await api("PUT", "/edge", { edge: 2 });
    await api("POST", "/scenes", { title: "The dock" });
    fixed([7, 10], [5, 10]);
    const { body } = await ask("even", { check: true });
    expect(body).toMatchObject({ spendDue: false, event: { data: { twist: { name: "POSTED" } } } });
    expect(body.event.data.twistSpends).toBeUndefined();
  });

  it("waits for a NO to be accepted or pushed", async () => {
    const { api, ask } = await adventure();
    await api("PUT", "/edge", { edge: 3 });
    await api("POST", "/scenes", { title: "The dock" });
    fixed([3, 10]);
    const { body } = await ask("even", { check: true });
    expect(body.spendDue).toBe(false);
    expect((await api("POST", `/queries/${body.event.id}/accept`)).body.spendDue).toBe(true);
    expect((await api("PUT", "/edge", { edge: 0 })).body).toMatchObject({ edge: 0, spendDue: false }); // emptied by hand
  });

  // Typed from the printed table, p.12. A 1-3 cost is paid as 3.
  const TABLE: Record<string, string[]> = {
    sprawl: ["ENCOUNTER 1", "ENCOUNTER 1", "ENCOUNTER 1", "ENVIRONMENTAL HAZARD 3", "ENVIRONMENTAL HAZARD 3", "INNOCENT IN DANGER 2", "PERSONAL PROBLEM 3", "LOST POSSESSION 3", "EDGE OF SANITY 3", "MALFUNCTION 3"],
    combat: ["EMPTY CLIP 1", "EMPTY CLIP 1", "EMPTY CLIP 1", "TAKE THE INITIATIVE 1", "TAKE THE INITIATIVE 1", "REACTION 1", "REROLL 2", "REINFORCEMENTS 3", "REINFORCEMENTS 3", "MALFUNCTION 3"],
    system: ["OVERNET/DEEP WEB ENCOUNTER 1", "OVERNET/DEEP WEB ENCOUNTER 1", "OVERNET SCRUTINY 3", "AI SENTIENCE +1 2", "AI SENTIENCE +1 2", "REROLL 2", "REROLL 2", "DAEMON SUMMONING 3", "DAEMON SUMMONING 3", "MALFUNCTION 3"],
  };
  it.each(Object.keys(TABLE))("reads every row of the %s column", (context) => {
    const rows = TABLE[context].map((_, i) => systemSpend(context as "sprawl", i + 1, 5, 1));
    expect(rows.map((r) => `${r.name} ${r.cost}`)).toEqual(TABLE[context]);
  });

  it("pays an AI's new level, and holds when that is more than the pool or past 5", () => {
    expect(systemSpend("system", 4, 3, 2)).toMatchObject({ cost: 3, sentience: 3 });
    expect(systemSpend("system", 5, 3, 3)).toMatchObject({ cost: 0, held: true });
    expect(systemSpend("system", 5, 9, 5)).toMatchObject({ cost: 0, held: true });
  });
});

describe("the crew", () => {
  it("import a saved sheet with every field intact, and show what the journal needs", async () => {
    const { api, token } = await adventure();
    const sheet = sheetWith("Vesper", 3, { notes: "Owes Ilse", portrait: "data:image/png;base64,AAAA" });
    const { status, body } = await api("POST", "/crew", { sheet });
    expect(status).toBe(201);
    expect(body.crew).toEqual([{ id: body.id, name: "Vesper", concept: "Ghost", profession: "Courier", health: 5, resolve: 3, firewall: 5, style: 3, ap: 0, rev: 1 }]);
    const opened = await call("GET", "/api/character", { "x-link-token": token, "x-character": body.id });
    expect(opened.body.sheet).toEqual(sheet);
  });

  it("save from the sheet, blank ones too, and only within their own adventure", async () => {
    const one = await adventure();
    const other = await crewed(1);
    const { id } = (await one.api("POST", "/crew")).body;
    const mine = { "x-link-token": one.token, "x-character": id };
    expect((await call("PUT", "/api/character", mine, { sheet: sheetWith("Okoro", 1), baseRev: 1 })).body.rev).toBe(2);
    expect((await one.api("GET", "")).body.crew[0]).toMatchObject({ name: "Okoro", style: 1 });
    for (const headers of [{ "x-link-token": other.token, "x-character": id }, { "x-link-token": one.token, "x-character": other.ids[0] }, { "x-character": id }] as Record<string, string>[]) {
      expect((await call("GET", "/api/character", headers)).status).toBe(401);
      expect((await call("PUT", "/api/character", headers, { sheet: {}, overwrite: true })).status).toBe(401);
    }
    expect((await other.api("POST", `/crew/${id}/style`)).status).toBe(404);
    expect((await other.api("DELETE", `/crew/${id}`)).status).toBe(404);
    expect((await other.ask("even", { by: id })).status).toBe(400);
  });

  it("open for the signed-in owner without the link, and never through a group's GM link", async () => {
    const { ids, state } = await crewed(1);
    const id = (await state()).id;
    expect((await call("GET", "/api/character", { ...SIGNED_IN, "x-campaign": id, "x-character": ids[0] })).status).toBe(200);
    expect((await call("GET", "/api/character", { "x-campaign": id, "x-character": ids[0] })).status).toBe(401);
    const group = await call("POST", "/api/campaigns", {}, { name: "Group" });
    const gm = { "x-link-token": new URL(group.body.gmLink).hash.replace("#gm=", "") };
    const member = (await call("POST", "/api/roster/characters", gm)).body.id;
    expect((await call("GET", "/api/character", { ...gm, "x-character": member })).status).toBe(401);
  });

  it("can leave and be put back", async () => {
    const { api, ids, as } = await crewed(1, 1);
    expect((await api("DELETE", `/crew/${ids[0]}`)).body.crew).toHaveLength(1);
    expect((await as(ids[0], "GET", "/api/character")).status).toBe(401);
    expect((await api("POST", `/crew/${ids[0]}/restore`)).body.crew).toHaveLength(2);
  });

  // Core p.258: 3 is one Step, 4 two, 5 three. Surveillance is TECH and COOL, survival BODY and FLEX. Above 5 is this app's ruling.
  it.each([["tech", 3, 0, 8], ["cool", 5, 0, 0], ["body", 0, 4, 6], ["flex", 5, 2, null], ["tech", 2, 5, null], ["body", 0, 7, 0]] as const)("%s rolls with surveillance %i and survival %i on it", async (attribute, surveillance, survival, second) => {
    const { ids, as, api, state } = await crewed(1);
    await api("PUT", "/meters", { surveillance, survival });
    const { body } = await as(ids[0], "POST", "/api/rolls", { label: "X", dice: [10], modifier: 0, attribute });
    const steps = second === null ? 0 : { 8: 1, 6: 2, 0: 3 }[second];
    const meter = attribute === "tech" || attribute === "cool" ? "surveillance" : "survival";
    if (!steps) expect(body.request.pressure).toBeUndefined();
    else expect(body.request.pressure).toEqual({ meter, level: meter === "survival" ? survival : surveillance, steps });
    expect(body.result.dice.map((d: any) => d.size)).toEqual(second === null ? [10] : second === 0 ? [6, 6] : [second]); // D10 down 3 Steps leaves no dice, so two D6
    expect(body.result.zeroDice).toBe(second === 0);
    if (steps) expect((await state()).events.at(-1).data.also[0]).toMatch(/^(Surveillance|Survival) \d: [123] Steps? down$/);
  });

  it("have their sheet rolls and pushes told in the story, and Style spent on a roll goes to the system", async () => {
    const { ids, as, state, api } = await crewed(2);
    fixed([4, 10], [3, 8], [2, 10], [1, 8]);
    const rolled = await as(ids[0], "POST", "/api/rolls", { label: "STEALTH", dice: [10, 8], modifier: 0, attribute: "flex" });
    expect(rolled.status).toBe(201);
    expect((await state()).events.at(-1)).toMatchObject({ kind: "roll", data: { by: { name: "Runner 1" }, label: "STEALTH", outcome: "Failed", dice: "D10 = 4, D8 = 3" } });
    await as(ids[0], "POST", `/api/rolls/${rolled.body.id}/push`);
    const { events } = await state();
    expect(events).toHaveLength(1);
    expect(events[0].data.pushed).toEqual({ outcome: "Failed", dice: "D10 = 2, D8 = 1", also: ["Fatigued", "Gain 1 Style", "Fumble"] }); // core p.225
    fixed([7, 10], [3, 8]);
    expect(rolled.body.systemEdge).toBeUndefined();
    expect((await as(ids[0], "POST", "/api/rolls", { label: "SHOOT", dice: [10, 8], modifier: 0, styleSpent: 2 })).body).toMatchObject({ systemEdge: 2, result: { successes: 3 } });
    expect(await state()).toMatchObject({ edge: 2, seq: 2 });
    const { markdown } = (await api("GET", "/markdown")).body;
    expect(markdown).toContain("> **Runner 1, STEALTH: Failed.** (D10 = 4, D8 = 3)\n>\n> **Pushed: Failed.** (D10 = 2, D8 = 1. Fatigued. Gain 1 Style. Fumble)");
    expect(markdown).toContain("**Runner 1, SHOOT: 3 successes.** (D10 = 7, D8 = 3. 2 Style spent, the system gains 2 Edge)");
    expect(markdown).toContain("System Edge 2");
    expect(markdown).toContain("## Crew\n\n- Runner 1, Ghost, Courier");
  });

  it("keep rolling while the journal is written to at the same moment", async () => {
    const { ids, as, api, state } = await crewed(1);
    const all = await Promise.all([as(ids[0], "POST", "/api/rolls", { label: "MELEE", dice: [6, 6], modifier: 0 }), api("POST", "/keywords", { question: "Who?" }), as(ids[0], "POST", "/api/rolls", { label: "FIX", dice: [6, 6], modifier: 0 })]);
    const kinds = (await state()).events.map((e: { kind: string }) => e.kind);
    expect(kinds.filter((k: string) => k === "roll")).toHaveLength(2);
    expect(all[0].status).toBe(201);
  });
});
