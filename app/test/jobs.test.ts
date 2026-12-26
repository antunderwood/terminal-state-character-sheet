import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { env, exports } from "cloudflare:workers";
import { DOCTRINES, JOB_LOCATIONS, PROFILES } from "../src/proxie-tables";
import { SECTORS } from "../src/sectors";
import { DEBRIEF, TRIGGERS } from "../src/triggers";
import { setRandomSource } from "../src/rolls";
import { hashToken } from "../src/tokens";

const ORIGIN = "https://terminal-state.test";

async function call(method: string, path: string, headers: Record<string, string>, body?: object) {
  const res = await exports.default.fetch(`${ORIGIN}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
}
beforeAll(async () => {
  await env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken("jobs-session"), "solo@example.com", Date.now() + 3_600_000).run();
});
afterEach(() => setRandomSource(null));

async function adventure() {
  const made = await call("POST", "/api/solo", { cookie: "__Host-ts_session=jobs-session" }, { name: "Hollows" });
  const token = new URL(made.body.link).hash.replace("#adventure=", "");
  return (method: string, path: string, body?: object) => call(method, `/api/solo${path}`, { "x-link-token": token }, body);
}
// Client, ask, target row and column, district and place, payout. The printed example (p.16), apart from its place: it reads
// 63 as The Slope, but the table on p.15 has The Hollows there, and the table rules.
const PRINTED = [9, 8, 4, 3, 6, 3, 6];

describe("jobs (pp.14 to 16)", () => {
  it("rolls the printed example's offer", async () => {
    const api = await adventure();
    const { status, body } = await api("POST", "/jobs", { typed: PRINTED });
    expect(status).toBe(201);
    expect(body.event).toMatchObject({
      kind: "job",
      data: {
        client: { roll: 9, text: "A movement (political, religious, or both)." },
        ask: { roll: 8, name: "INFILTRATE", text: "get in, get the information, get out." },
        target: { dice: [4, 3], word: "LIABILITY" },
        location: { dice: [6, 3], district: "Harney", name: "The Hollows", sector: 15 },
        payout: { roll: 6, text: "Payment in access: codes, introductions, a door that was closed." },
        typed: true,
      },
    });
    expect(body.job).toMatchObject({ id: body.event.id, taken: null });
    expect((await api("GET", "")).body.job).toEqual(body.job);
  });

  it("rolls seven dice of its own, and refuses typed dice that do not fit", async () => {
    const api = await adventure();
    for (const typed of [[1], [11, 1, 1, 1, 1, 1, 1], [1, 1, 7, 1, 1, 1, 1], "x"]) expect((await api("POST", "/jobs", { typed })).status).toBe(400);
    expect((await api("POST", "/jobs")).body.event.data).toMatchObject({ typed: false, client: { text: expect.any(String) }, target: { word: expect.any(String) } });
  });

  it("p.15: every place on the location table has the core book's sector", () => {
    const plain = (s: string) => s.replace("CBZ", "Commercial Business Zone").replace("’", "'").replace("&", "and");
    for (const { places } of JOB_LOCATIONS) {
      expect(places).toHaveLength(6);
      for (const p of places) expect(SECTORS.find((s) => s.number === p.sector)!.name).toContain(plain(p.name));
    }
    // Typed from the printed table.
    expect(JOB_LOCATIONS.map((d) => d.places.map((p) => p.sector).join(" "))).toEqual(["1 1 0 0 0 0", "4 4 2 2 3 3", "5 6 6 8 7 7", "9 9 9 10 10 10", "12 12 13 13 11 11", "14 14 15 15 16 16"]);
  });

  it("p.15: the target can be rolled once more, but only once", async () => {
    const api = await adventure();
    const { id } = (await api("POST", "/jobs", { typed: PRINTED })).body.event;
    const again = await api("POST", `/jobs/${id}/target`, { typed: [2, 3] });
    expect(again.body.event).toMatchObject({ id, seq: 1, data: { target: { dice: [2, 3], word: "CURFEW" }, firstTarget: "LIABILITY", client: { roll: 9 } } });
    expect((await api("POST", `/jobs/${id}/target`)).status).toBe(409);
    expect((await api("GET", "")).body).toMatchObject({ seq: 1, job: { offer: { target: { word: "CURFEW" } } } });
  });

  it("p.16: taking it rolls the lie, sets the meters if asked, and writes the client and the questions down", async () => {
    const api = await adventure();
    const { id } = (await api("POST", "/jobs", { typed: PRINTED })).body.event;
    const { body } = await api("POST", `/jobs/${id}/take`, { typed: [5], meters: true });
    expect(body).toMatchObject({ surveillance: 0, survival: 2, job: { id, taken: { seq: 2, surfaced: false, lie: { roll: 5, text: "The job is bait (for you, or for someone watching you)." } } } }); // core p.212
    expect(body.items.map((i: any) => [i.list, i.text])).toEqual([
      ["cast", "Client: A movement (political, religious, or both)."],
      ["thread", "INFILTRATE, The Hollows: who is the client, and what do they really want?"],
      ["thread", "INFILTRATE, The Hollows: why you?"],
    ]);
    expect((await api("POST", "/jobs")).status).toBe(409);
    for (const verb of ["take", "decline", "target"]) expect((await api("POST", `/jobs/${id}/${verb}`)).status).toBe(409);
  });

  it("says so when a sector starts at 0 and 0", async () => {
    const api = await adventure();
    const { id } = (await api("POST", "/jobs", { typed: [9, 8, 4, 3, 5, 1, 6] })).body.event; // Little Jordania, core p.196
    await api("POST", `/jobs/${id}/take`, { typed: [5], meters: true });
    expect((await api("GET", "/markdown")).body.markdown).toContain("Meters set for Little Jordania. This sector starts at Surveillance 0, Survival 0.");
  });

  it("leaves the meters alone unless asked", async () => {
    const api = await adventure();
    await api("PUT", "/meters", { surveillance: 4, survival: 1 });
    const { id } = (await api("POST", "/jobs", { typed: PRINTED })).body.event;
    expect((await api("POST", `/jobs/${id}/take`)).body).toMatchObject({ surveillance: 4, survival: 1 });
  });

  it("keeps the lie out of the Markdown until it surfaces, once", async () => {
    const api = await adventure();
    const { id } = (await api("POST", "/jobs", { typed: PRINTED })).body.event;
    expect((await api("POST", `/jobs/${id}/surface`)).status).toBe(409);
    await api("POST", `/jobs/${id}/take`, { typed: [5], meters: true });
    const held = (await api("GET", "/markdown")).body.markdown;
    expect(held).toContain("> **A job offer.**\n>\n> - Client: A movement (political, religious, or both).\n> - Ask: INFILTRATE: get in, get the information, get out.\n> - Target: LIABILITY\n> - Location: The Hollows, Harney\n> - Payout: Payment in access");
    expect(held).toContain("> **The job is taken.** Meters set for The Hollows: Surveillance 0, Survival 2.");
    expect(held).not.toMatch(/bait|\blie\b/i);
    expect((await api("POST", `/jobs/${id}/surface`)).body.job.taken.surfaced).toBe(true);
    expect((await api("POST", `/jobs/${id}/surface`)).status).toBe(409);
    expect((await api("GET", "/markdown")).body.markdown).toContain("> **The lie surfaces.** The job is bait");
  });

  it("p.14: an offer can be turned down, which leaves a thread, and a finished job makes room for the next", async () => {
    const api = await adventure();
    const first = (await api("POST", "/jobs", { typed: PRINTED })).body.event.id;
    expect((await api("POST", "/jobs")).status).toBe(409);
    expect((await api("POST", `/jobs/${first}/finish`)).status).toBe(409);
    const no = (await api("POST", `/jobs/${first}/decline`)).body;
    expect(no).toMatchObject({ job: null, items: [{ list: "thread", text: "Turned down: INFILTRATE, The Hollows. The client remembers." }] });
    expect((await api("POST", `/jobs/${first}/take`)).status).toBe(404);
    const second = (await api("POST", "/jobs", { typed: PRINTED })).body.event.id;
    await api("POST", `/jobs/${second}/take`);
    expect((await api("POST", `/jobs/${second}/finish`)).body.job.finished).toBeTruthy();
    expect((await api("POST", `/jobs/${second}/surface`)).status).toBe(409);
    expect((await api("POST", "/jobs")).status).toBe(201);
  });

  it("takes the player's own job through the same steps, lie, meters, lists and debrief", async () => {
    const api = await adventure();
    const { status, body } = await api("POST", "/jobs", { own: { ask: " Get the *chip* back ", client: "Odalys", sector: 15, payout: "Debt cleared" } });
    expect(status).toBe(201);
    expect(body.event.data).toMatchObject({ own: true, client: { text: "Odalys" }, ask: { name: "Get the *chip* back" }, target: null, location: { name: "The Hollows", district: "Harney", sector: 15 }, payout: { roll: null, text: "Debt cleared" } });
    const { id } = body.event;
    expect((await api("POST", `/jobs/${id}/target`)).status).toBe(409);
    const taken = (await api("POST", `/jobs/${id}/take`, { typed: [5], meters: true })).body;
    expect(taken).toMatchObject({ surveillance: 0, survival: 2, job: { taken: { lie: { roll: 5 } } } }); // core p.212
    expect(taken.items.map((i: any) => i.text)).toEqual(["Client: Odalys", "Get the *chip* back, The Hollows: who is the client, and what do they really want?", "Get the *chip* back, The Hollows: why you?"]);
    expect((await api("POST", `/jobs/${id}/finish`)).body.job.finished.pay).toMatch(/pay you wrote down/);
    expect((await api("POST", `/jobs/${id}/debrief`, { members: [{ ap: [0], rep: [] }] })).status).toBe(201);
    const { markdown } = (await api("GET", "/markdown")).body;
    expect(markdown).toContain("> **A job of your own.**\n>\n> - Client: Odalys\n> - Ask: Get the \\*chip\\* back\n> - Location: The Hollows, Harney\n> - Payout: Debt cleared");
    expect(markdown).toContain("Job finished: Get the \\*chip\\* back, The Hollows.");
  });

  it("needs only the ask for the player's own job", async () => {
    const api = await adventure();
    for (const own of [null, "x", {}, { ask: " " }, { ask: "x".repeat(2001) }, { ask: "a", client: "x".repeat(1001) }, { ask: 1 }, { ask: "a", client: 1 }, { ask: "a", payout: "x".repeat(501) }, { ask: "a", sector: 17 }, { ask: "a", sector: "1" }]) expect((await api("POST", "/jobs", { own })).status).toBe(400);
    const { id } = (await api("POST", "/jobs", { own: { ask: "Find my sister" } })).body.event;
    expect((await api("POST", `/jobs/${id}/take`, { meters: true })).status).toBe(400);
    const { body } = await api("POST", `/jobs/${id}/take`, { typed: [4] });
    expect(body.items.map((i: any) => i.text)).toEqual(["Find my sister: who is the client, and what do they really want?", "Find my sister: why you?"]);
    const done = (await api("POST", `/jobs/${id}/finish`)).body;
    expect(done).toMatchObject({ event: { data: { ask: "Find my sister", place: "" } }, job: { finished: { pay: "No: the payment did not exist." } } });
    const { markdown } = (await api("GET", "/markdown")).body;
    expect(markdown).toContain("> **A job of your own.**\n>\n> - Ask: Find my sister\n");
    expect(markdown).toContain("Job finished: Find my sister.");
  });

  it("keeps a long job and client whole, under a short name", async () => {
    const api = await adventure();
    const ask = "Get the datachip out of the tenement before the sweep. " + "The building is cleared tomorrow. ".repeat(20) + "\n\nNobody may know.";
    const client = "Odalys, a fixer who pulled me out of the checkpoint mess two jobs ago, and who has never once let me forget it since";
    const { body } = await api("POST", "/jobs", { own: { ask, client } });
    expect(body.event.data).toMatchObject({ ask: { name: "Get the datachip out of the tenement before the sweep", text: ask }, client: { text: client } });
    const { items } = (await api("POST", `/jobs/${body.event.id}/take`)).body;
    expect(items.map((i: any) => i.text)).toEqual(["Client: Odalys, a fixer who pulled me out of the checkpoint mess two...", "Get the datachip out of the tenement before the sweep: who is the client, and what do they really want?", "Get the datachip out of the tenement before the sweep: why you?"]);
    const { markdown } = (await api("GET", "/markdown")).body;
    expect(markdown).toContain(`> - Client: ${client}\n> - Ask: ${ask.replace(/\s*\n\n/, " ")}\n`);
  });

  it("belongs to its own adventure", async () => {
    const [one, two] = [await adventure(), await adventure()];
    const { id } = (await one("POST", "/jobs")).body.event;
    expect((await two("POST", `/jobs/${id}/take`)).status).toBe(404);
    expect((await two("GET", "")).body.job).toBeNull();
  });
});

describe("doctrine (pp.21 to 25)", () => {
  it("has ten full profiles on each of the five tables, and the five printed ones", () => {
    expect(Object.entries(DOCTRINES).map(([k, rows]) => `${k} ${rows.length}`)).toEqual(["street 10", "corporate 10", "mesh 10", "sprawl 10", "nor 10"]);
    for (const d of [...Object.values(DOCTRINES).flat(), ...Object.values(PROFILES)]) for (const line of [d.prefers, d.breaks, d.never]) expect(line).toMatch(/^[^\n]{8,220}\.$/);
  });

  // Typed from the printed tables, first and last of each.
  it.each([
    ["street", 1, "numbers and a loud show of force.", "chases you out of the territory they’re paid to hold — past the block, they stop."],
    ["street", 10, "desperation tactics, because they’re already out of options.", "values its own life above the grudge, which makes it deadly but makes it predictable."],
    ["corporate", 2, "cameras on you, everything logged and clean.", "does the ugly thing on record — kill the cameras and you change what they’ll do."],
    ["mesh", 8, "negotiation when it knows what it stands to lose.", "agrees to anything that ends it — bargain with its survival, not against it."],
    ["sprawl", 6, "holding the zone it knows.", "follows you past the edge of its own turf."],
    ["nor", 1, "flagging your identity before you ever see a weapon.", "touches a cleared profile without authorization — the right FACE walks you past them."],
    ["nor", 10, "cold, surgical, minimal-exposure elimination.", "accepts collateral to its own standing — make the clean kill impossible and it aborts."],
  ])("%s %i", async (from, roll, prefers, never) => {
    const api = await adventure();
    expect((await api("POST", "/doctrines", { from, typed: [roll], name: "Two guards" })).body.event).toMatchObject({ kind: "doctrine", data: { name: "Two guards", from, roll, prefers, never, typed: true } });
  });

  it("uses a printed profile without a roll, and is in the Markdown", async () => {
    const api = await adventure();
    const { body } = await api("POST", "/doctrines", { from: "corpsec" });
    expect(body.event.data).toMatchObject({ name: "Corpsec patrol", never: "pursues below street level — it’s not in their contract." });
    expect(body.event.data.roll).toBeUndefined();
    expect((await api("GET", "/markdown")).body.markdown).toContain("> **Corpsec patrol.**\n>\n> - Prefers: cover, suppression, and waiting for backup.\n> - Breaks: when half the squad");
  });

  it("takes the player's own three lines, without a roll (pp.21 and 22)", async () => {
    const api = await adventure();
    const own = { from: "own", name: "Gate guards", prefers: " talking first,\nhands on their guns ", breaks: "when one of them is hurt", never: "leaves the gate" };
    const { status, body } = await api("POST", "/doctrines", own);
    expect(status).toBe(201);
    expect(body.event).toMatchObject({ kind: "doctrine", data: { name: "Gate guards", from: "own", prefers: "talking first, hands on their guns", breaks: "when one of them is hurt", never: "leaves the gate" } });
    expect(body.event.data.roll).toBeUndefined();
    expect((await api("GET", "/markdown")).body.markdown).toContain("> **Gate guards.**\n>\n> - Prefers: talking first, hands on their guns\n> - Breaks: when one of them is hurt\n> - Never: leaves the gate");
    for (const wrong of [{ never: " " }, { breaks: undefined }, { prefers: "x".repeat(301) }]) expect((await api("POST", "/doctrines", { ...own, ...wrong })).status).toBe(400);
  });

  it("refuses a table that does not exist, a long name and a bad die", async () => {
    const api = await adventure();
    for (const body of [{}, { from: "toString" }, { from: "street", typed: [11] }, { from: "street", name: "x".repeat(101) }]) expect((await api("POST", "/doctrines", body)).status).toBe(400);
  });
});

const surv = (row: number, change: number) => ({ meter: "surveillance", row, change });
const surviv = (row: number, change: number) => ({ meter: "survival", row, change });

describe("closing a scene (p.18, core pp.258 and 259)", () => {
  // The change columns, typed from the printed tables.
  it("has the printed changes", () => {
    const column = (meter: "surveillance" | "survival") => TRIGGERS[meter].map((t) => t.changes.join("/")).join(" ");
    expect(column("surveillance")).toBe("1 1 1/2 2 1 1 1/2 2 1 1 1 1/2 1 1 1/2 1 1 1 2 2 2 2 -1 -1 -1/-2 -2");
    expect(column("survival")).toBe("1 1/2 2 1 1 2 1 1 1/2 1 1 2 1 1/2 2 1 1 2 -1 -1/-2 -1 -2");
  });

  it("moves both meters by what happened, once a scene", async () => {
    const api = await adventure();
    expect((await api("POST", "/closes")).status).toBe(409);
    await api("POST", "/scenes", { title: "The dock" });
    const { status, body } = await api("POST", "/closes", { triggers: [surv(2, 2), surv(10, 1), surviv(0, 1)] });
    expect(status).toBe(201);
    expect(body).toMatchObject({ surveillance: 3, survival: 1, event: { kind: "close", data: { from: { surveillance: 0, survival: 0 }, to: { surveillance: 3, survival: 1 } } } });
    expect((await api("POST", "/closes")).status).toBe(409);
    expect((await api("GET", "/markdown")).body.markdown).toContain("> **The scene closes.** Surveillance 0 to 3, Survival 0 to 1.\n>\n> - Violence with witnesses or cameras: Surveillance +2\n> - Fleeing the scene under alert: Surveillance +1\n> - Non-fatal injury: Survival +1");
  });

  it("refuses what the tables do not allow, and a second recovery", async () => {
    const api = await adventure();
    await api("POST", "/scenes", { title: "The dock" });
    for (const triggers of [[surv(0, 2)], [surv(26, 1)], [surv(-1, 1)], [surv(0, 1), surv(0, 1)], [{ meter: "toString", row: 0, change: 1 }], [null], "x", [surv(22, -1), surviv(18, -1)]]) {
      expect((await api("POST", "/closes", { triggers })).status).toBe(400);
    }
    expect((await api("POST", "/closes", { triggers: [] })).body).toMatchObject({ surveillance: 0, survival: 0 });
  });

  it("any scene can lower a meter once, as a bribe does (core p.258)", async () => {
    const api = await adventure();
    await api("PUT", "/meters", { surveillance: 3, survival: 1 });
    await api("POST", "/scenes", { title: "The clerk" });
    expect((await api("POST", "/closes", { triggers: [surv(23, -1), surviv(0, 1)] })).body).toMatchObject({ surveillance: 2, survival: 2 });
  });

  it("a downtime scene takes one recovery, never below 0, and comes between jobs", async () => {
    const api = await adventure();
    await api("PUT", "/meters", { surveillance: 1, survival: 3 });
    await api("POST", "/scenes", { title: "Bathhouse", downtime: true });
    expect((await api("POST", "/closes", { triggers: [surv(22, -1), surviv(18, -1)] })).status).toBe(400);
    expect((await api("POST", "/closes", { triggers: [surv(25, -2), surviv(9, 1)] })).body).toMatchObject({ surveillance: 0, survival: 4 });
    const { id } = (await api("POST", "/jobs", { typed: PRINTED })).body.event;
    await api("POST", `/jobs/${id}/take`);
    expect((await api("POST", "/scenes", { title: "Rest", downtime: true })).status).toBe(409);
  });

  it("p.13: Edge empties after a finished job plus one full downtime scene, and not before", async () => {
    const api = await adventure();
    const scene = async (downtime: boolean) => {
      expect((await api("POST", "/scenes", { title: "Scene", downtime })).status).toBe(201);
      return (await api("POST", "/closes")).body;
    };
    await api("PUT", "/edge", { edge: 2 });
    expect((await scene(true)).edge).toBe(2); // no job yet
    const { id } = (await api("POST", "/jobs", { typed: PRINTED })).body.event;
    await api("POST", `/jobs/${id}/take`);
    expect((await scene(false)).edge).toBe(2);
    await api("POST", `/jobs/${id}/finish`);
    expect((await scene(false)).edge).toBe(2); // not downtime
    expect(await scene(true)).toMatchObject({ edge: 0, event: { data: { emptied: 2 } } });
  });
});

describe("the debrief (p.19, core p.274)", () => {
  const finished = async (payout = 6, lie = 5) => {
    const api = await adventure();
    const { id } = (await api("POST", "/jobs", { typed: [...PRINTED.slice(0, 6), payout] })).body.event;
    await api("POST", `/jobs/${id}/take`, { typed: [lie] });
    return { api, id, done: (await api("POST", `/jobs/${id}/finish`)).body };
  };

  it("has the printed questions: 7 for AP, and Rep up and down", () => {
    expect(DEBRIEF.ap).toHaveLength(7);
    expect(DEBRIEF.rep.map((q) => q.change).join(" ")).toBe("1 1 1 1 1 -1 -1 -1");
  });

  it("counts each yes, once per job", async () => {
    const { api, id } = await finished();
    const { body } = await api("POST", `/jobs/${id}/debrief`, { members: [{ ap: [0, 1, 5], rep: [1, 3, 7] }] });
    expect(body).toMatchObject({ job: null, event: { data: { members: [{ name: "You", ap: 3, rep: 1 }] } } });
    expect((await api("POST", `/jobs/${id}/debrief`, { members: [{ ap: [], rep: [] }] })).status).toBe(404);
    expect((await api("GET", "/markdown")).body.markdown).toContain("> **Debrief.** You: AP +3, Rep +1.");
  });

  it("keeps whose answers they are, so the story can lead to each sheet", async () => {
    const { api, id } = await finished();
    const [reyes, okoro] = [(await api("POST", "/crew", { sheet: { _v: 1, name: "Reyes" } })).body.id, (await api("POST", "/crew", { sheet: { _v: 1, name: "Okoro" } })).body.id];
    const { body } = await api("POST", `/jobs/${id}/debrief`, { members: [{ id: okoro, ap: [0], rep: [] }, { id: reyes, ap: [], rep: [7] }] });
    expect(body.event.data.members).toEqual([{ id: okoro, name: "Okoro", ap: 1, rep: 0, onSheet: true }, { id: reyes, name: "Reyes", ap: 0, rep: -1, onSheet: true }]);
  });

  it("core p.274: adds the AP and Rep to each sheet, and Rep never goes below 0", async () => {
    const { api, id } = await finished();
    const add = async (sheet: object) => (await api("POST", "/crew", { sheet: { _v: 1, ...sheet } })).body.id as string;
    const ids = [await add({ name: "Reyes", ap: "4", rep: "5", _ov: ["hp"], fix: "D10" }), await add({ name: "Okoro", rep: "1" }), await add({ name: "Blank" })];
    const { body } = await api("POST", `/jobs/${id}/debrief`, { members: [{ id: ids[0], ap: [0, 1, 5], rep: [0, 1] }, { id: ids[1], ap: [], rep: [5, 6, 7] }, { id: ids[2], ap: [0], rep: [0] }] });
    expect(body.crew.map((c: any) => c.ap)).toEqual([7, 0, 1]);
    const row = async (i: number) => { const r = (await env.DB.prepare("SELECT sheet, rep, rev FROM character WHERE id = ?").bind(ids[i]).first<{ sheet: string; rep: number; rev: number }>())!; return { ...r, sheet: JSON.parse(r.sheet) }; };
    expect(await row(0)).toMatchObject({ rep: 7, sheet: { name: "Reyes", ap: "7", rep: "7", fix: "D10", _ov: ["hp", "rep"], _cred: true } });
    expect((await row(1)).sheet).toMatchObject({ ap: "0", rep: "0", _ov: ["rep"] });
    // A character who has no Rep yet gets it from the builder, not from here.
    expect((await row(2)).sheet).toEqual({ _v: 1, name: "Blank", ap: "1" });
    expect((await api("GET", "/markdown")).body.markdown).toContain("Now on the sheets.");
    expect((await api("POST", `/jobs/${id}/debrief`, { members: [{ id: ids[0], ap: [0], rep: [] }] })).status).toBe(404);
    expect((await row(0)).sheet.ap).toBe("7");
    // Out of the story, it stays earned (ADR 0013), and says so.
    expect((await api("POST", "/removing", { id: body.event.id })).body.says.join(" ")).toContain("The AP and Rep stay on the character sheets");
    await api("POST", "/removals", { id: body.event.id, putBack: true });
    expect((await row(0)).sheet).toMatchObject({ ap: "7", rep: "7" });
  });

  it("only after the job, and only with real questions", async () => {
    const { api, id } = await finished();
    for (const members of [undefined, [], [{ ap: [7], rep: [] }], [{ ap: [0, 0], rep: [] }], [{ ap: [], rep: [-1] }], [null], [{ ap: [], rep: [] }, { ap: [], rep: [] }]]) expect((await api("POST", `/jobs/${id}/debrief`, { members })).status).toBe(400);
    const other = await adventure();
    const job = (await other("POST", "/jobs")).body.event.id;
    expect((await other("POST", `/jobs/${job}/debrief`, { members: [{ ap: [], rep: [] }] })).status).toBe(409);
  });

  it.each([[1, 5, /^No: short/], [3, 5, /^No: short/], [4, 5, /^Yes/], [10, 5, /^Yes/], [8, 5, /quiet/], [6, 5, /ask PROXIE/], [9, 5, /^Not yet/], [10, 4, /^No: the payment/]])("p.19: payout %i with lie %i", async (payout, lie, hint) => {
    expect((await finished(payout, lie)).done.job.finished.pay).toMatch(hint);
  });

  it("p.19: deferred pay becomes a thread", async () => {
    const { api, id } = await finished(9);
    const { body } = await api("POST", `/jobs/${id}/debrief`, { members: [{ ap: [0], rep: [] }] });
    expect(body.items.at(-1)).toMatchObject({ list: "thread", text: "Deferred pay for INFILTRATE, The Hollows. When it arrives: Rep +1." });
  });
});
