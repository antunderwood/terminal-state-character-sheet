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

// Die n of the roll shows faces[n]: base dice (highest first), then accuracy, datalink, helpers.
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
  roller: string;
  request: { dice: number[]; modifier: number; accuracyDie?: number; datalinkDie?: number; helpers?: number[]; passive?: boolean };
  result: { dice: Die[]; successes: number; success: boolean; mishap: boolean; extraMishap: boolean; passive: boolean; style: number };
};

async function rollAs(token: string, body: object) {
  const res = await api("POST", "/api/rolls", token, body);
  return { status: res.status, rolled: (await res.json()) as Rolled };
}

describe("accuracy and datalink dice", () => {
  it("an accuracy die is rolled after the base dice, kind accuracy, and its successes count", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([7, 10], [2, 8], [10, 10]);
    const { status, rolled } = await rollAs(c.edit, { label: "SHOOT", dice: [8, 10], modifier: 0, accuracyDie: 10 });
    expect(status).toBe(201);
    expect(rolled.result.dice).toEqual([
      { size: 10, value: 7, kind: "base" },
      { size: 8, value: 2, kind: "base" },
      { size: 10, value: 10, kind: "accuracy" },
    ]);
    expect(rolled.result.successes).toBe(3);
    expect(rolled.request.accuracyDie).toBe(10);
  });

  it("a datalink die is rolled and counted, kind datalink", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([2, 8], [6, 8]);
    const { rolled } = await rollAs(c.edit, { label: "HACK", dice: [8], modifier: 0, datalinkDie: 8 });
    expect(rolled.result.dice.map((d) => d.kind)).toEqual(["base", "datalink"]);
    expect(rolled.result).toMatchObject({ successes: 1, success: true });
  });

  it("a 1 on an accuracy or datalink die is not a base mishap, but is flagged as extraMishap", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([8, 8], [1, 6], [1, 6]);
    const { rolled } = await rollAs(c.edit, { label: "", dice: [8], modifier: 0, accuracyDie: 6, datalinkDie: 6 });
    expect(rolled.result).toMatchObject({ mishap: false, extraMishap: true, successes: 1 });
  });

  it("step modifiers apply to the base dice only", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    setRandomSource(() => 0.5);
    const { rolled } = await rollAs(c.edit, { label: "", dice: [6, 6], modifier: 2, accuracyDie: 6 });
    expect(rolled.result.dice.map((d) => `${d.kind}${d.size}`)).toEqual(["base10", "base6", "accuracy6"]);
  });

  it("refuses an accuracy or datalink size that is not a die", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    expect((await rollAs(c.edit, { label: "", dice: [6], modifier: 0, accuracyDie: 7 })).status).toBe(400);
    expect((await rollAs(c.edit, { label: "", dice: [6], modifier: 0, datalinkDie: "D8" })).status).toBe(400);
  });
});

describe("helpers", () => {
  it("each helper rolls only its skill die, successes are added, kind helper", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([2, 8], [6, 6], [10, 12]);
    const { rolled } = await rollAs(c.edit, { label: "", dice: [8], modifier: 0, helpers: [6, 12] });
    expect(rolled.result.dice).toEqual([
      { size: 8, value: 2, kind: "base" },
      { size: 6, value: 6, kind: "helper" },
      { size: 12, value: 10, kind: "helper" },
    ]);
    expect(rolled.result.successes).toBe(3);
    expect(rolled.request.helpers).toEqual([6, 12]);
  });

  it("a 1 on a helper is not a mishap for the roller", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([8, 8], [1, 6]);
    const { rolled } = await rollAs(c.edit, { label: "", dice: [8], modifier: 0, helpers: [6] });
    expect(rolled.result).toMatchObject({ mishap: false, extraMishap: true });
  });

  it("allows three helpers and refuses a fourth", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    setRandomSource(() => 0.5);
    expect((await rollAs(c.edit, { label: "", dice: [8], modifier: 0, helpers: [6, 8, 10] })).status).toBe(201);
    expect((await rollAs(c.edit, { label: "", dice: [8], modifier: 0, helpers: [6, 8, 10, 12] })).status).toBe(400);
  });

  it("refuses a helper that is not a die size", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    expect((await rollAs(c.edit, { label: "", dice: [8], modifier: 0, helpers: [9] })).status).toBe(400);
    expect((await rollAs(c.edit, { label: "", dice: [8], modifier: 0, helpers: "6" })).status).toBe(400);
  });
});

describe("passive rolls", () => {
  it("the passive flag is stored in the request and recorded on the result", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    setRandomSource(() => 0.5);
    const { rolled } = await rollAs(c.edit, { label: "", dice: [8], modifier: 0, passive: true });
    expect(rolled.request.passive).toBe(true);
    expect(rolled.result.passive).toBe(true);
    const listed = (await (await api("GET", "/api/rolls", gm)).json()) as { rolls: Rolled[] };
    expect(listed.rolls[0].result.passive).toBe(true);
  });

  it("a roll without the flag is not passive; a non-boolean flag is refused", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    setRandomSource(() => 0.5);
    expect((await rollAs(c.edit, { label: "", dice: [8], modifier: 0 })).rolled.result.passive).toBe(false);
    expect((await rollAs(c.edit, { label: "", dice: [8], modifier: 0, passive: "yes" })).status).toBe(400);
  });
});

describe("pushing a roll with extra dice", () => {
  it("a push re-rolls the base and helper dice but keeps accuracy and datalink dice, and counts them all (core p.225)", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([3, 8], [7, 6], [8, 8], [2, 6], [9, 8], [6, 6]); // roll: base, accuracy, datalink, helper; push: base, helper
    const first = await api("POST", "/api/rolls", c.edit, { label: "", dice: [8], modifier: 0, accuracyDie: 6, datalinkDie: 8, helpers: [6] });
    const entry = (await first.json()) as Rolled & { id: string };
    const pushed = await api("POST", `/api/rolls/${entry.id}/push`, c.edit);
    expect(pushed.status).toBe(200);
    const body = (await pushed.json()) as { result: { push: { after: Die[]; successes: number } } };
    expect(body.result.push.after).toEqual([
      { size: 8, value: 9, kind: "base" },
      { size: 6, value: 7, kind: "accuracy" },
      { size: 8, value: 8, kind: "datalink" },
      { size: 6, value: 6, kind: "helper" },
    ]);
    expect(body.result.push.successes).toBe(4);
  });

  it("a passive roll cannot be pushed", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([8, 8]);
    const first = await api("POST", "/api/rolls", c.edit, { label: "", dice: [8], modifier: 0, passive: true });
    const entry = (await first.json()) as { id: string };
    expect((await api("POST", `/api/rolls/${entry.id}/push`, c.edit)).status).toBe(409);
  });

  it("a mishap on an accuracy die does not stop a push", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    fixed([8, 8], [1, 6], [7, 8]);
    const first = await api("POST", "/api/rolls", c.edit, { label: "", dice: [8], modifier: 0, accuracyDie: 6 });
    const entry = (await first.json()) as { id: string };
    expect((await api("POST", `/api/rolls/${entry.id}/push`, c.edit)).status).toBe(200);
  });
});

describe("free rolls", () => {
  it("the GM link can roll with no character: roller Referee, dice as entered", async () => {
    const { gm } = await newCampaign();
    fixed([6, 10], [6, 8]);
    const { status, rolled } = await rollAs(gm, { label: "Security door", dice: [10, 8], modifier: 0 });
    expect(status).toBe(201);
    expect(rolled.roller).toBe("Referee");
    expect(rolled.result.successes).toBe(2);
  });

  it("a Join link cannot roll, free or otherwise", async () => {
    const { join } = await newCampaign();
    expect((await rollAs(join, { label: "x", dice: [8], modifier: 0 })).status).toBe(403);
  });

  it("an Edit link with no characterId rolls as its own character, never free", async () => {
    const { gm } = await newCampaign();
    const c = await newCharacter(gm, "Vex");
    setRandomSource(() => 0.5);
    expect((await rollAs(c.edit, { label: "x", dice: [8], modifier: 0 })).rolled.roller).toBe("Vex");
  });
});
