// The core rulebook's extra dice, push limits and non-skill rolls. Expected results come from the page
// named in each test, not from the code.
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
  };
  return tokenOf(body.gmLink);
}

// Die n of the roll shows faces[n]: base dice (highest first), then weapon, datalink, helpers, then a burst's ammo die.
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
type Entry = {
  id: string;
  request: Record<string, unknown>;
  result: {
    dice: Die[];
    successes: number;
    success: boolean;
    mishap: boolean;
    ammo?: { die: number; value: number; empty: boolean };
    drop?: number;
    push?: { after: Die[]; success: boolean; jam: boolean; fumble: boolean; reliability: { value: number; drops: boolean } | null };
  };
  error?: string;
};
async function send(gm: string, path: string, body?: object) {
  const res = await api("POST", path, gm, body);
  return { status: res.status, entry: (await res.json()) as Entry };
}
const shoot = { label: "SHOOT", dice: [8, 10], modifier: 0, accuracyDie: 10, ammoDie: 8, gear: true, reliabilityDie: 10 };
const kinds = (e: Entry) => e.result.dice.filter((d) => d.kind !== "base").map((d) => `${d.kind} D${d.size}`);
const many = (n: number): [number, number][] => Array.from({ length: n }, () => [3, 6]);

describe("weapon dice", () => {
  it.each<[string, string, string[]]>([
    ["p.227: a weapon adds one accuracy die", "normal", ["accuracy D10"]],
    ["p.86: a rare weapon rolls two accuracy dice", "rare", ["accuracy D10", "accuracy D10"]],
    ["p.235: a quick shot adds none", "quick", []],
    ["p.235: a burst rolls two accuracy dice", "burst", ["accuracy D10", "accuracy D10"]],
    ["p.235: a called shot rolls two accuracy dice", "called", ["accuracy D10", "accuracy D10"]],
    ["p.236: full auto adds the accuracy die on the first attack", "auto", ["accuracy D10"]],
    ["p.236: later full-auto attacks use the ammo die instead", "follow", ["ammo D8"]],
  ])("%s", async (_name, attack, expected) => {
    const gm = await newCampaign();
    const { status, entry } = await send(gm, "/api/rolls", { ...shoot, attack });
    expect(status).toBe(201);
    expect(kinds(entry)).toEqual(expected);
  });

  it("p.236: each full-auto attack is one Step down", async () => {
    const gm = await newCampaign();
    for (const attack of ["auto", "follow"]) {
      const { entry } = await send(gm, "/api/rolls", { ...shoot, attack });
      expect(entry.result.dice.filter((d) => d.kind === "base").map((d) => d.size)).toEqual([10, 6]);
    }
  });

  it.each([[1, true], [2, false]])("p.235: a burst then rolls the ammo die; %i empties the weapon: %s", async (value, empty) => {
    const gm = await newCampaign();
    fixed([3, 10], [3, 8], [10, 10], [9, 10], [value, 8]);
    const { entry } = await send(gm, "/api/rolls", { ...shoot, attack: "burst" });
    expect(entry.result.successes).toBe(3); // the ammo die is not a success die
    expect(entry.result.ammo).toEqual({ die: 8, value, empty });
  });

  it("a follow-up attack without an ammo die, and an unknown attack, are refused", async () => {
    const gm = await newCampaign();
    expect((await send(gm, "/api/rolls", { label: "x", dice: [8], modifier: 0, attack: "follow" })).status).toBe(400);
    expect((await send(gm, "/api/rolls", { label: "x", dice: [8], modifier: 0, attack: "spray" })).status).toBe(400);
  });
});

describe("Doing it With Style (p.227)", () => {
  it("each Style is one automatic success, and the roll cannot be pushed", async () => {
    const gm = await newCampaign();
    fixed([2, 8]);
    const { entry } = await send(gm, "/api/rolls", { label: "FIX", dice: [8], modifier: 0, styleSpent: 2 });
    expect(entry.result).toMatchObject({ successes: 2, success: true });
    const pushed = await send(gm, `/api/rolls/${entry.id}/push`);
    expect(pushed.status).toBe(409);
    expect(pushed.entry.error).toMatch(/Style/);
  });
  it("more than three is refused", async () => {
    const gm = await newCampaign();
    expect((await send(gm, "/api/rolls", { label: "FIX", dice: [8], modifier: 0, styleSpent: 4 })).status).toBe(400);
  });
});

describe("pushing with a weapon", () => {
  it("p.236: full auto cannot be pushed", async () => {
    const gm = await newCampaign();
    for (const attack of ["auto", "follow"]) {
      fixed([3, 10], [3, 6], [3, 10]);
      const { entry } = await send(gm, "/api/rolls", { ...shoot, attack });
      expect((await send(gm, `/api/rolls/${entry.id}/push`)).status).toBe(409);
    }
  });
  it("p.225: both accuracy dice are kept, a failed push rolls reliability, and a 1 is a jam", async () => {
    const gm = await newCampaign();
    fixed([3, 10], [3, 8], [4, 10], [5, 10]);
    const { entry } = await send(gm, "/api/rolls", { ...shoot, attack: "called" });
    await api("PATCH", "/api/table", gm, { edge: 2 }); // the Referee pays to push
    fixed([1, 10], [2, 8], [1, 10]);
    const { entry: after } = await send(gm, `/api/rolls/${entry.id}/push`);
    expect(after.result.push?.after.map((d) => d.value)).toEqual([1, 2, 4, 5]);
    expect(after.result.push).toMatchObject({ success: false, jam: true, fumble: false, reliability: { value: 1, drops: true } });
  });
});

describe("rolls that are not skills", () => {
  it.each<[string, string, number[], [number, number][], number, number]>([
    ["p.243 armor: two dice, each success stops one damage, a 1 costs a Step", "armor", [8, 8], [[6, 8], [1, 8]], 1, 1],
    ["p.122 Firewall: one D6 per point, each 1 is a Breach", "firewall", [6, 6, 6, 6], [[6, 6], [1, 6], [1, 6], [6, 6]], 2, 2],
    ["p.87 ammo: two dice, any 1 costs one Step", "ammo", [8, 8], [[1, 8], [1, 8]], 0, 1],
    ["p.53 credit: two dice, each 1 costs a Step", "credit", [8, 8], [[1, 8], [1, 8]], 0, 2],
    ["p.53 credit: no 1 costs nothing", "credit", [8, 8], [[2, 8], [8, 8]], 1, 0],
  ])("%s", async (_name, check, dice, faces, successes, drop) => {
    const gm = await newCampaign();
    fixed(...faces);
    const { status, entry } = await send(gm, "/api/rolls", { label: check, check, dice, modifier: 0 });
    expect(status).toBe(201);
    expect(entry.result).toMatchObject({ successes, drop, mishap: false });
    expect((await send(gm, `/api/rolls/${entry.id}/push`)).status).toBe(409);
  });

  it("the wrong dice for a check are refused", async () => {
    const gm = await newCampaign();
    const status = async (check: string, dice: number[]) => (await send(gm, "/api/rolls", { label: "x", check, dice, modifier: 0 })).status;
    expect(await status("armor", [8])).toBe(400);
    expect(await status("credit", [8, 10])).toBe(400);
    expect(await status("firewall", [])).toBe(400);
    expect(await status("firewall", [8, 8])).toBe(400);
    expect(await status("firewall", many(21).map(() => 6))).toBe(400);
    expect(await status("luck", [6, 6])).toBe(400);
  });
});
