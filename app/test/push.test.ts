import { env, exports } from "cloudflare:workers";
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
  const body = (await (await api("POST", "/api/campaigns", undefined, { name: "Neon Rain" })).json()) as { gmLink: string; joinLink: string };
  await api("PATCH", "/api/table", tokenOf(body.gmLink), { edge: 99 }); // the Referee pays for each push here (core p.257)
  return { gm: tokenOf(body.gmLink), join: tokenOf(body.joinLink) };
}

async function newCharacter(gm: string, name: string) {
  const made = (await (await api("POST", "/api/roster/characters", gm)).json()) as { id: string; editLink: string };
  await api("PUT", `/api/roster/characters/${made.id}`, gm, { sheet: { _v: 1, name }, overwrite: true });
  return { id: made.id, edit: tokenOf(made.editLink) };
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

type Die = { size: number; value: number; kind: string };
type Push = {
  before: Die[];
  after: Die[];
  successes: number;
  success: boolean;
  anyOne: boolean;
  noIllEffect: boolean;
  surplusSuccesses: number;
  condition: "physical" | "mental" | null;
  styleGained: number;
  fumble: boolean;
  jam: boolean;
  reliability: { die: number; value: number; drops: boolean } | null;
};
type Rolled = { id: string; result: { dice: Die[]; push?: Push } };

async function rollAs(token: string, body: object): Promise<Rolled> {
  return (await (await api("POST", "/api/rolls", token, body)).json()) as Rolled;
}
async function pushAs(token: string, id: string) {
  const res = await api("POST", `/api/rolls/${id}/push`, token);
  return { status: res.status, body: (await res.json()) as Rolled & { error?: string } };
}

describe("pushing a roll", () => {
  it("re-rolls every base die, stores the outcome in the same log entry and changes no sheet", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([3, 10], [4, 8]); // fails
    const r = await rollAs(c.edit, { label: "MELEE", dice: [8, 10], modifier: 0, attribute: "body" });
    fixed([7, 10], [8, 8]);
    const { status, body } = await pushAs(c.edit, r.id);
    expect(status).toBe(200);
    expect(body.result.push).toMatchObject({
      before: [{ size: 10, value: 3, kind: "base" }, { size: 8, value: 4, kind: "base" }],
      after: [{ size: 10, value: 7, kind: "base" }, { size: 8, value: 8, kind: "base" }],
      successes: 2,
      success: true,
    });
    const listed = (await (await api("GET", "/api/rolls", gm)).json()) as { rolls: Rolled[] };
    expect(listed.rolls).toHaveLength(1);
    expect(listed.rolls[0].result.push?.after[0].value).toBe(7);
    expect(listed.rolls[0].result.dice[0].value).toBe(3); // the original roll is kept
    const sheet = (await (await api("GET", `/api/roster/characters/${c.id}`, gm)).json()) as { sheet: object };
    expect(sheet.sheet).toEqual({ _v: 1, name: "Vex" });
  });

  it("a success with no 1s has no ill effect and reports surplus successes", async () => {
    const { gm } = await newCampaign();
    fixed([2, 10], [3, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8, 10], modifier: 0, attribute: "tech" });
    fixed([10, 10], [6, 8]); // 2 + 1 successes
    const { body } = await pushAs(gm, r.id);
    expect(body.result.push).toMatchObject({
      success: true, successes: 3, anyOne: false, noIllEffect: true, surplusSuccesses: 2,
      condition: null, styleGained: 0, fumble: false, jam: false, reliability: null,
    });
  });

  it.each([
    ["body", "physical"],
    ["flex", "physical"],
    ["tech", "mental"],
    ["cool", "mental"],
  ])("a failed %s push reports a %s Condition and 1 Style", async (attribute, condition) => {
    const { gm } = await newCampaign();
    fixed([3, 8], [4, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8, 8], modifier: 0, attribute });
    fixed([2, 8], [5, 8]);
    const { body } = await pushAs(gm, r.id);
    expect(body.result.push).toMatchObject({ success: false, noIllEffect: false, condition, styleGained: 1, surplusSuccesses: 0 });
  });

  it("a failed push without a stored attribute reports no Condition type but still 1 Style", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8], modifier: 0 });
    fixed([4, 8]);
    const { body } = await pushAs(gm, r.id);
    expect(body.result.push).toMatchObject({ condition: null, styleGained: 1 });
  });

  it("a 1 after the push is a fumble, even on a success, and no Condition on a success", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8], [4, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8, 8], modifier: 0, attribute: "body" });
    fixed([1, 8], [7, 8]);
    const { body } = await pushAs(gm, r.id);
    expect(body.result.push).toMatchObject({ success: true, anyOne: true, noIllEffect: false, fumble: true, jam: false, condition: null });
  });

  it("with gear a 1 after the push is a jam, not a fumble", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8], [4, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8, 8], modifier: 0, attribute: "flex", gear: true });
    fixed([1, 8], [7, 8]);
    const { body } = await pushAs(gm, r.id);
    expect(body.result.push).toMatchObject({ fumble: false, jam: true, reliability: null }); // success: no reliability roll
  });

  it("a 1 on a kept accuracy die jams, even on a success (core p.225)", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8], [1, 8]); // base fails; accuracy shows 1
    const r = await rollAs(gm, { label: "x", dice: [8], modifier: 0, attribute: "body", accuracyDie: 8, gear: true });
    expect(r.result.dice.map((d) => d.value)).toEqual([3, 1]);
    fixed([7, 8]);
    const { status, body } = await pushAs(gm, r.id);
    expect(status).toBe(200);
    expect(body.result.push).toMatchObject({ success: true, anyOne: true, noIllEffect: false, fumble: false, jam: true });
  });

  it("a 1 on a helper's die is not a fumble for the roller", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8], [1, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8], modifier: 0, attribute: "body", helpers: [8] });
    fixed([7, 8], [1, 8]);
    expect((await pushAs(gm, r.id)).body.result.push).toMatchObject({ anyOne: false, noIllEffect: true, fumble: false });
  });

  it("a talent such as Educated allows a second push, from the first one's dice, and no third (core p.69)", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8], [2, 6]);
    const r = await rollAs(gm, { label: "FIX", dice: [8], modifier: 0, attribute: "tech", accuracyDie: 6, pushes: 2 });
    fixed([4, 8]);
    expect((await pushAs(gm, r.id)).body.result.push).toMatchObject({ success: false, styleGained: 1 });
    fixed([7, 8]);
    const { body } = await pushAs(gm, r.id);
    expect(body.result.push).toMatchObject({ success: true, before: [{ value: 4 }, { value: 2 }], after: [{ value: 7 }, { value: 2 }] });
    expect(body.result).toMatchObject({ firstPush: { success: false, after: [{ value: 4 }, { value: 2 }] } });
    expect((await pushAs(gm, r.id)).status).toBe(409);
  });

  it("Pride adds a D12, takes no Style, and cannot be pushed (core p.31, p.55)", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8], [10, 12]);
    const r = await rollAs(gm, { label: "FIX with Pride", dice: [8], modifier: 0, attribute: "tech", pride: true });
    expect(r.result).toMatchObject({ successes: 2, dice: [{ kind: "base" }, { size: 12, value: 10, kind: "pride" }] });
    expect((await pushAs(gm, r.id)).status).toBe(409);
    expect((await api("POST", "/api/rolls", gm, { label: "x", dice: [8], modifier: 0, pride: true, styleSpent: 1 })).status).toBe(400);
  });

  it("a Fabricant cannot push a skill below D8 (core p.58)", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8], [4, 6]);
    const r = await rollAs(gm, { label: "FIX", dice: [8, 6], modifier: 0, attribute: "tech", fabricantLowSkill: true });
    const { status, body } = await pushAs(gm, r.id);
    expect(status).toBe(409);
    expect(body.error).toMatch(/Fabricant/);
  });

  it("a 1 after pushing a hack is a Glitch, +1 for each further 1 (core p.124)", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8], [4, 8], [1, 6]);
    const hack = await rollAs(gm, { label: "DATAMINE", dice: [8, 8], modifier: 0, attribute: "tech", datalinkDie: 6 });
    fixed([1, 8], [1, 8]);
    expect((await pushAs(gm, hack.id)).body.result.push).toMatchObject({ glitch: { bonus: 2 } });
    fixed([3, 8], [4, 8]);
    const plain = await rollAs(gm, { label: "DATAMINE", dice: [8, 8], modifier: 0, attribute: "tech" });
    fixed([1, 8], [7, 8]);
    expect((await pushAs(gm, plain.id)).body.result.push).not.toHaveProperty("glitch");
  });

  it("a deleted character's roll cannot be pushed", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([3, 8]);
    const r = await rollAs(c.edit, { label: "x", dice: [8], modifier: 0 });
    await api("DELETE", `/api/roster/characters/${c.id}`, gm);
    expect((await pushAs(gm, r.id)).status).toBe(404);
  });

  it("a malformed stored row cannot break the log or the push", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8]);
    const good = await rollAs(gm, { label: "ok", dice: [8], modifier: 0 });
    const campaign = (await env.DB.prepare("SELECT campaign_id AS c FROM roll WHERE id = ?").bind(good.id).first<{ c: string }>())!.c;
    await env.DB.prepare("INSERT INTO roll (id, campaign_id, character_id, roller, label, request, result, created_at) VALUES ('bad', ?, NULL, 'GM', 'bad', '{oops', 'nope', ?)")
      .bind(campaign, Date.now() + 1000)
      .run();
    const listed = await api("GET", "/api/rolls", gm);
    expect(listed.status).toBe(200);
    const rolls = ((await listed.json()) as { rolls: { id: string }[] }).rolls;
    expect(rolls.map((r) => r.id)).toEqual([good.id]);
    expect((await pushAs(gm, "bad")).status).toBe(409);
  });

  it("a failed push with gear rolls the reliability die and a 1 drops it one step", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8], [4, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8, 8], modifier: 0, attribute: "flex", gear: true, reliabilityDie: 8 });
    fixed([2, 8], [5, 8], [1, 8]);
    expect((await pushAs(gm, r.id)).body.result.push?.reliability).toEqual({ die: 8, value: 1, drops: true });

    fixed([3, 8], [4, 8]);
    const r2 = await rollAs(gm, { label: "x", dice: [8, 8], modifier: 0, attribute: "flex", gear: true, reliabilityDie: 8 });
    fixed([2, 8], [5, 8], [2, 8]);
    expect((await pushAs(gm, r2.id)).body.result.push?.reliability).toEqual({ die: 8, value: 2, drops: false });
  });

  it("a failed push with gear but no reliability die reports no reliability roll", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8], modifier: 0, gear: true });
    fixed([4, 8]);
    expect((await pushAs(gm, r.id)).body.result.push?.reliability).toBeNull();
  });

  it("zero dice push re-rolls 2D6 and both must succeed", async () => {
    const { gm } = await newCampaign();
    fixed([6, 6], [3, 6]);
    const r = await rollAs(gm, { label: "x", dice: [], modifier: 0 });
    fixed([6, 6], [6, 6]);
    expect((await pushAs(gm, r.id)).body.result.push).toMatchObject({ success: true, successes: 1 });
  });

  it("only base dice are re-rolled: other kinds keep their value and count", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8], [4, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8, 8], modifier: 0 });
    // Ticket #27 adds accuracy dice at roll time; stand one in directly.
    const row = await env.DB.prepare("SELECT result FROM roll WHERE id = ?").bind(r.id).first<{ result: string }>();
    const stored = JSON.parse(row!.result);
    stored.dice.push({ size: 8, value: 6, kind: "accuracy" });
    await env.DB.prepare("UPDATE roll SET result = ? WHERE id = ?").bind(JSON.stringify(stored), r.id).run();
    fixed([2, 8], [2, 8]);
    const { body } = await pushAs(gm, r.id);
    expect(body.result.push?.after).toEqual([
      { size: 8, value: 2, kind: "base" },
      { size: 8, value: 2, kind: "base" },
      { size: 8, value: 6, kind: "accuracy" },
    ]);
    expect(body.result.push).toMatchObject({ successes: 1, success: true });
  });
});

describe("push refusals", () => {
  it("is refused after a mishap on the base dice", async () => {
    const { gm } = await newCampaign();
    fixed([1, 8], [1, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8, 8], modifier: 0 });
    const { status, body } = await pushAs(gm, r.id);
    expect(status).toBe(409);
    expect(body.error).toMatch(/mishap/i);
  });

  it("is allowed when only one of two base dice shows a 1 (core p.224)", async () => {
    const { gm } = await newCampaign();
    fixed([1, 8], [4, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8, 8], modifier: 0 });
    fixed([6, 8], [2, 8]);
    const { status, body } = await pushAs(gm, r.id);
    expect(status).toBe(200);
    expect(body.result.push).toMatchObject({ success: true, successes: 1, anyOne: false });
  });

  it("is refused on a passive roll", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8], modifier: 0 });
    const row = await env.DB.prepare("SELECT request FROM roll WHERE id = ?").bind(r.id).first<{ request: string }>();
    await env.DB.prepare("UPDATE roll SET request = ? WHERE id = ?").bind(JSON.stringify({ ...JSON.parse(row!.request), passive: true }), r.id).run();
    const { status, body } = await pushAs(gm, r.id);
    expect(status).toBe(409);
    expect(body.error).toMatch(/passive/i);
  });

  it("is refused a second time and the first push stays", async () => {
    const { gm } = await newCampaign();
    fixed([3, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8], modifier: 0 });
    fixed([4, 8]);
    await pushAs(gm, r.id);
    const second = await pushAs(gm, r.id);
    expect(second.status).toBe(409);
    expect(second.body.error).toMatch(/already/i);
    const listed = (await (await api("GET", "/api/rolls", gm)).json()) as { rolls: Rolled[] };
    expect(listed.rolls[0].result.push?.after[0].value).toBe(4);
  });
});

describe("push access", () => {
  it("a GM link can push any roll of its Campaign", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([3, 8]);
    const r = await rollAs(c.edit, { label: "x", dice: [8], modifier: 0 });
    fixed([7, 8]);
    expect((await pushAs(gm, r.id)).status).toBe(200);
  });

  it("an Edit link cannot push another character's roll", async () => {
    const { gm } = await newCampaign();
    const a = await newCharacter(gm, "Vex");
    const b = await newCharacter(gm, "Kit");
    fixed([3, 8]);
    const r = await rollAs(a.edit, { label: "x", dice: [8], modifier: 0 });
    expect((await pushAs(b.edit, r.id)).status).toBe(403);
  });

  it("a Join link is 403", async () => {
    const { gm, join } = await newCampaign();
    fixed([3, 8]);
    const r = await rollAs(gm, { label: "x", dice: [8], modifier: 0 });
    expect((await pushAs(join, r.id)).status).toBe(403);
  });

  it("another Campaign's roll is 404 and an unknown id is 404", async () => {
    const one = await newCampaign();
    const two = await newCampaign();
    fixed([3, 8]);
    const r = await rollAs(one.gm, { label: "x", dice: [8], modifier: 0 });
    expect((await pushAs(two.gm, r.id)).status).toBe(404);
    expect((await pushAs(one.gm, "no-such-roll")).status).toBe(404);
  });

  it("validates the optional attribute, gear and reliabilityDie", async () => {
    const { gm } = await newCampaign();
    for (const bad of [{ attribute: "luck" }, { gear: "yes" }, { reliabilityDie: 7 }]) {
      expect((await api("POST", "/api/rolls", gm, { label: "x", dice: [8], modifier: 0, ...bad })).status).toBe(400);
    }
  });
});
