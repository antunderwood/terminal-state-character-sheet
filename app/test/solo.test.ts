import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { ACTIONS, SUBJECTS, TWISTS } from "../src/proxie-tables";
import { setRandomSource } from "../src/rolls";

// Page numbers are the printed ones in PROXIE Alpha v2.
const ORIGIN = "https://terminal-state.test";
const OWNER = "test-owner-key"; // its hash is set in vitest.config.ts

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

async function adventure(meters: { surveillance?: number; survival?: number } = {}) {
  const made = await call("POST", "/api/solo", { "x-owner-key": OWNER }, { name: "Hollows" });
  expect(made.status).toBe(201);
  const token = new URL(made.body.link).hash.replace("#adventure=", "");
  const api = (method: string, path: string, body?: object) => call(method, `/api/solo${path}`, { "x-link-token": token }, body);
  if (meters.surveillance || meters.survival) await api("PUT", "/meters", meters);
  let n = 0;
  const ask = (confidence: string, more: object = {}) => api("POST", "/queries", { question: `Question ${++n}?`, confidence, meter: "surveillance", ...more });
  return { api, ask, token };
}

describe("solo adventures", () => {
  it("are created only with the owner key", async () => {
    const group = await call("POST", "/api/campaigns", {}, { name: "Group" });
    const gm = new URL(group.body.gmLink).hash.replace("#gm=", "");
    expect((await call("POST", "/api/solo", {}, { name: "x" })).status).toBe(401);
    expect((await call("POST", "/api/solo", { "x-owner-key": "wrong" }, { name: "x" })).status).toBe(403);
    expect((await call("POST", "/api/solo", { "x-owner-key": gm }, { name: "x" })).status).toBe(403);
    expect((await call("POST", "/api/solo", { "x-link-token": gm }, { name: "x" })).status).toBe(401);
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
