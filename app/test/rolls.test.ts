import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { setRandomSource } from "../src/rolls";

const ORIGIN = "https://terminal-state.test";
const tokenOf = (link: string) => new URL(link).hash.replace(/^#[a-z]+=/, "");

async function api(method: string, path: string, token?: string, body?: object) {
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

async function newCharacter(gm: string, name: string) {
  const made = (await (await api("POST", "/api/roster/characters", gm)).json()) as { id: string; editLink: string };
  await api("PUT", `/api/roster/characters/${made.id}`, gm, { sheet: { _v: 1, name }, overwrite: true });
  return { id: made.id, edit: tokenOf(made.editLink) };
}

// A fixed random source: die n of the roll shows values[n] (dice are rolled highest first).
// Each entry is the face wanted on a die of the given size, as a float that rolls exactly it.
const face = (value: number, size: number) => (value - 0.5) / size;
function fixed(...faces: [value: number, size: number][]) {
  let i = 0;
  setRandomSource(() => {
    const [value, size] = faces[i++];
    return face(value, size);
  });
}
afterEach(() => setRandomSource(null));

type Die = { size: number; value: number; kind: string };
type Rolled = {
  id: string;
  roller: string;
  label: string;
  request: { dice: number[]; modifier: number };
  result: { dice: Die[]; zeroDice: boolean; successes: number; success: boolean; mishap: boolean; style: number };
};

async function rollAs(token: string, body: object) {
  const res = await api("POST", "/api/rolls", token, body);
  return { status: res.status, rolled: (await res.json()) as Rolled };
}
const sizes = (r: Rolled) => r.result.dice.map((d) => d.size);

describe("rolling the dice", () => {
  it("rolls the submitted dice, highest first, each die recorded with its size, value and kind", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([4, 10], [3, 8]);
    const { status, rolled } = await rollAs(c.edit, { label: "SHOOT", dice: [8, 10], modifier: 0 });
    expect(status).toBe(201);
    expect(rolled.result.dice).toEqual([
      { size: 10, value: 4, kind: "base" },
      { size: 8, value: 3, kind: "base" },
    ]);
    expect(rolled.roller).toBe("Vex");
    expect(rolled.label).toBe("SHOOT");
  });

  it("without a fixed source the dice are real values within their size", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    const { rolled } = await rollAs(c.edit, { label: "x", dice: [6, 12], modifier: 0 });
    for (const d of rolled.result.dice) {
      expect(d.value).toBeGreaterThanOrEqual(1);
      expect(d.value).toBeLessThanOrEqual(d.size);
    }
  });
});

describe("successes and mishaps", () => {
  it("5 is no success, 6 is one", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([5, 6], [5, 6]);
    expect((await rollAs(c.edit, { label: "", dice: [6, 6], modifier: 0 })).rolled.result).toMatchObject({ successes: 0, success: false });
    fixed([6, 6], [5, 6]);
    expect((await rollAs(c.edit, { label: "", dice: [6, 6], modifier: 0 })).rolled.result).toMatchObject({ successes: 1, success: true });
  });

  it("9 on a D10 is one success, 10 on a D10 or D12 is two, and 10 or more on one die is two not more", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([9, 10], [2, 6]);
    expect((await rollAs(c.edit, { label: "", dice: [6, 10], modifier: 0 })).rolled.result.successes).toBe(1);
    fixed([10, 10], [2, 6]);
    expect((await rollAs(c.edit, { label: "", dice: [6, 10], modifier: 0 })).rolled.result.successes).toBe(2);
    fixed([12, 12], [11, 12]);
    expect((await rollAs(c.edit, { label: "", dice: [12, 12], modifier: 0 })).rolled.result.successes).toBe(4);
  });

  it("successes add across dice", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([8, 8], [6, 6]);
    expect((await rollAs(c.edit, { label: "", dice: [6, 8], modifier: 0 })).rolled.result.successes).toBe(2);
  });

  // Core p.224: "If both base dice in your skill roll show a 1, or if you are rolling one die and roll a 1".
  it.each<[string, number[], [number, number][], boolean]>([
    ["both base dice show 1", [6, 12], [[1, 12], [1, 6]], true],
    ["one of two base dice shows 1", [6, 12], [[12, 12], [1, 6]], false],
    ["one of two base dice shows 1 on a failed roll", [6, 8], [[1, 8], [3, 6]], false],
    ["a lone die shows 1", [8], [[1, 8]], true],
    ["a lone die shows 2", [8], [[2, 8]], false],
    ["zero dice: both D6 show 1", [], [[1, 6], [1, 6]], true],
    ["zero dice: one D6 shows 1", [], [[1, 6], [6, 6]], false],
  ])("mishap (core p.224): %s", async (_name, dice, faces, mishap) => {
    const { gm } = await newCampaign();
    fixed(...faces);
    expect((await rollAs(gm, { label: "x", dice, modifier: 0 })).rolled.result.mishap).toBe(mishap);
  });
});

describe("stepping", () => {
  const stepped = async (dice: number[], modifier: number) => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    setRandomSource(() => 0.99);
    const { rolled } = await rollAs(c.edit, { label: "", dice, modifier });
    return rolled;
  };

  it("step up raises the higher die first", async () => {
    expect(sizes(await stepped([6, 8], 1))).toEqual([10, 6]);
    expect(sizes(await stepped([8, 8], 1))).toEqual([10, 8]);
  });

  it("then the other die once the higher is a D12", async () => {
    expect(sizes(await stepped([6, 8], 3))).toEqual([12, 8]);
    expect(sizes(await stepped([6, 8], 4))).toEqual([12, 10]);
  });

  it("never above two D12s: each surplus step is one Style", async () => {
    const r = await stepped([10, 8], 4);
    expect(sizes(r)).toEqual([12, 12]);
    expect(r.result.style).toBe(1);
    expect((await stepped([12, 12], 3)).result.style).toBe(3);
    expect((await stepped([6, 8], 2)).result.style).toBe(0);
  });

  it("step down lowers the lower die first", async () => {
    expect(sizes(await stepped([10, 8], -1))).toEqual([10, 6]);
    expect(sizes(await stepped([12, 12], -2))).toEqual([12, 8]);
  });

  it("a D6 stepped down is removed", async () => {
    expect(sizes(await stepped([8, 6], -1))).toEqual([8]);
    expect(sizes(await stepped([6, 6], -1))).toEqual([6]);
    expect(sizes(await stepped([10, 6], -2))).toEqual([8]);
  });

  it("a step up from no dice makes a D6, then steps it up, with no free Style", async () => {
    const one = await stepped([], 1);
    expect(sizes(one)).toEqual([6]);
    expect(one.result).toMatchObject({ zeroDice: false, style: 0 });
    expect(sizes(await stepped([], 2))).toEqual([8]);
    expect(sizes(await stepped([6], -1))).toEqual([6, 6]);
  });

  it("zero dice roll 2D6 and the result says so", async () => {
    for (const r of [await stepped([6], -1), await stepped([], 0), await stepped([8, 6], -3)]) {
      expect(sizes(r)).toEqual([6, 6]);
      expect(r.result.zeroDice).toBe(true);
    }
    expect((await stepped([8, 8], 0)).result.zeroDice).toBe(false);
  });

  it("zero dice succeed only when both show a success", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([6, 6], [5, 6]);
    expect((await rollAs(c.edit, { label: "", dice: [], modifier: 0 })).rolled.result).toMatchObject({ success: false, successes: 0 });
    fixed([6, 6], [6, 6]);
    expect((await rollAs(c.edit, { label: "", dice: [], modifier: 0 })).rolled.result).toMatchObject({ success: true, successes: 1 });
  });

  it("the request is stored as submitted, the result as rolled", async () => {
    const r = await stepped([6, 8], 1);
    expect(r.request).toEqual({ dice: [6, 8], modifier: 1 });
    expect(r.result.dice).toHaveLength(2);
  });
});

describe("validation", () => {
  it("rejects bad bodies with 400 and logs nothing", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    const bad: object[] = [
      { label: "x", dice: [7], modifier: 0 },
      { label: "x", dice: [6, 6, 6], modifier: 0 },
      { label: "x", dice: "D8", modifier: 0 },
      { label: "x", dice: [8], modifier: 7 },
      { label: "x", dice: [8], modifier: -7 },
      { label: "x", dice: [8], modifier: 1.5 },
      { label: "x", dice: [8], modifier: "1" },
      { label: "x", dice: [8] },
      { label: "x".repeat(101), dice: [8], modifier: 0 },
      { dice: [8], modifier: 0 },
    ];
    for (const body of bad) expect((await api("POST", "/api/rolls", c.edit, body)).status).toBe(400);
    expect((await api("POST", "/api/rolls", c.edit, { label: "x".repeat(100), dice: [8], modifier: -6 })).status).toBe(201);
    expect(((await (await api("GET", "/api/rolls", c.edit)).json()) as { rolls: unknown[] }).rolls).toHaveLength(1);
  });

  it("rejects a body that is not JSON", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    const res = await exports.default.fetch(`${ORIGIN}/api/rolls`, { method: "POST", headers: { "x-link-token": c.edit }, body: "nope" });
    expect(res.status).toBe(400);
  });
});

describe("who may roll", () => {
  it("an Edit link rolls as its own character", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    expect((await rollAs(c.edit, { label: "x", dice: [8], modifier: 0, characterId: c.id })).status).toBe(201);
  });

  it("an Edit link cannot roll as another character, in or out of its Campaign", async () => {
    const { gm } = await newCampaign();
    const vex = await newCharacter(gm, "Vex");
    const kade = await newCharacter(gm, "Kade");
    expect((await rollAs(vex.edit, { label: "x", dice: [8], modifier: 0, characterId: kade.id })).status).toBe(403);
    const other = await newCampaign();
    const stranger = await newCharacter(other.gm, "Stranger");
    expect((await rollAs(vex.edit, { label: "x", dice: [8], modifier: 0, characterId: stranger.id })).status).toBe(403);
  });

  it("a GM link rolls as any character of its Campaign, named in the log", async () => {
    const { gm } = await newCampaign();
    const kade = await newCharacter(gm, "Kade");
    const { status, rolled } = await rollAs(gm, { label: "FORCE", dice: [8], modifier: 0, characterId: kade.id });
    expect(status).toBe(201);
    expect(rolled.roller).toBe("Kade");
  });

  it("a GM link can roll without a character, as Referee", async () => {
    const { gm } = await newCampaign();
    const { status, rolled } = await rollAs(gm, { label: "NPC", dice: [8], modifier: 0 });
    expect(status).toBe(201);
    expect(rolled.roller).toBe("Referee");
  });

  it("a GM link cannot roll as a character of another Campaign or an unknown one", async () => {
    const { gm } = await newCampaign();
    const other = await newCampaign();
    const stranger = await newCharacter(other.gm, "Stranger");
    expect((await rollAs(gm, { label: "x", dice: [8], modifier: 0, characterId: stranger.id })).status).toBe(404);
    expect((await rollAs(gm, { label: "x", dice: [8], modifier: 0, characterId: "nope" })).status).toBe(404);
  });

  it("a Join link alone is refused, and nothing is logged", async () => {
    const { gm, join } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    expect((await api("POST", "/api/rolls", join, { label: "x", dice: [8], modifier: 0 })).status).toBe(403);
    expect((await api("POST", "/api/rolls", join, { label: "x", dice: [8], modifier: 0, characterId: c.id })).status).toBe(403);
    expect(((await (await api("GET", "/api/rolls", gm)).json()) as { rolls: unknown[] }).rolls).toHaveLength(0);
  });

  it("no token or an unknown token is 401", async () => {
    expect((await api("POST", "/api/rolls", undefined, { label: "x", dice: [8], modifier: 0 })).status).toBe(401);
    expect((await api("GET", "/api/rolls", "nope")).status).toBe(401);
  });

  it("a trashed character's Edit link cannot roll", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    await api("DELETE", `/api/roster/characters/${c.id}`, gm);
    expect((await api("POST", "/api/rolls", c.edit, { label: "x", dice: [8], modifier: 0 })).status).toBe(401);
  });

  it("a character with no name rolls as (unnamed)", async () => {
    const { gm } = await newCampaign();
    const made = (await (await api("POST", "/api/roster/characters", gm)).json()) as { editLink: string };
    expect((await rollAs(tokenOf(made.editLink), { label: "x", dice: [8], modifier: 0 })).rolled.roller).toBe("(unnamed)");
  });
});

describe("the roll log", () => {
  type Log = { rolls: (Rolled & { createdAt: number })[] };
  const log = async (token: string) => (await (await api("GET", "/api/rolls", token)).json()) as Log;

  it("lists newest first and is readable with any of the three links", async () => {
    const { gm, join } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    for (const label of ["first", "second", "third"]) await rollAs(c.edit, { label, dice: [8], modifier: 0 });
    for (const token of [gm, join, c.edit]) {
      const { rolls } = await log(token);
      expect(rolls.map((r) => r.label)).toEqual(["third", "second", "first"]);
    }
  });

  it("shows who, what for, dice, successes and outcome", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([1, 8], [1, 6]);
    await rollAs(c.edit, { label: "SHOOT", dice: [6, 8], modifier: 0 });
    const [entry] = (await log(gm)).rolls;
    expect(entry.roller).toBe("Vex");
    expect(entry.label).toBe("SHOOT");
    expect(entry.result).toMatchObject({ successes: 0, success: false, mishap: true });
    expect(entry.result.dice).toHaveLength(2);
  });

  it("is scoped to the Campaign of the link", async () => {
    const a = await newCampaign();
    const b = await newCampaign();
    const ca = await newCharacter(a.gm, "Vex");
    const cb = await newCharacter(b.gm, "Kade");
    await rollAs(ca.edit, { label: "in A", dice: [8], modifier: 0 });
    await rollAs(cb.edit, { label: "in B", dice: [8], modifier: 0 });
    expect((await log(a.gm)).rolls.map((r) => r.label)).toEqual(["in A"]);
    expect((await log(b.join)).rolls.map((r) => r.label)).toEqual(["in B"]);
  });

  it("returns the newest 50", async () => {
    const { gm } = await newCampaign();
    for (let i = 0; i < 52; i++) await rollAs(gm, { label: `r${i}`, dice: [6], modifier: 0 });
    const { rolls } = await log(gm);
    expect(rolls).toHaveLength(50);
    expect(rolls[0].label).toBe("r51");
    expect(rolls[49].label).toBe("r2");
  });

  it("never includes sheet data", async () => {
    const { gm } = await newCampaign();
    const made = (await (await api("POST", "/api/roster/characters", gm)).json()) as { id: string; editLink: string };
    await api("PUT", `/api/roster/characters/${made.id}`, gm, { sheet: { _v: 1, name: "Vex", rep: "zzrep", cred: "zzcred", secretnote: "hidden" }, overwrite: true });
    const edit = tokenOf(made.editLink);
    const created = await (await api("POST", "/api/rolls", edit, { label: "x", dice: [8], modifier: 0 })).text();
    const listed = await (await api("GET", "/api/rolls", edit)).text();
    for (const text of [created, listed]) expect(text).not.toMatch(/hidden|secretnote|zzrep|zzcred|"sheet"/);
  });

  it("keeps the roller's name as text for the host to render safely", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "<b>Vex</b>");
    await rollAs(c.edit, { label: "<i>x</i>", dice: [8], modifier: 0 });
    const [entry] = (await log(gm)).rolls;
    expect(entry.roller).toBe("<b>Vex</b>");
    expect(entry.label).toBe("<i>x</i>");
  });
});
