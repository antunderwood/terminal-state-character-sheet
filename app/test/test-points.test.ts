// Every test point is played here and must end where its name says (ADR 0015).
import { beforeAll, describe, expect, it } from "vitest";
import { env, exports } from "cloudflare:workers";
import config from "../wrangler.jsonc?raw";
import { serveSoloPage } from "../src/solo";
import { POINTS, UNLUCKY, type TestPoint } from "../src/test-points";
import { handleRolls, setRandomSource } from "../src/rolls";
import { hashToken } from "../src/tokens";

const ORIGIN = "https://terminal-state.test";
async function call(method: string, path: string, headers: Record<string, string>, body?: object) {
  const res = await exports.default.fetch(`${ORIGIN}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) });
  expect(res.ok, `${method} ${path}: ${res.status} ${await res.clone().text()}`).toBe(true);
  return (await res.json()) as any;
}
beforeAll(async () => {
  await env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken("points-session"), "solo@example.com", Date.now() + 3_600_000).run();
});

// The same few lines as playPoint in solo-page.html.
async function play(point: TestPoint) {
  const { link } = await call("POST", "/api/solo", { cookie: "__Host-ts_session=points-session" }, { name: point.name });
  const headers = { "x-link-token": new URL(link).hash.replace("#adventure=", "") };
  const ids: Record<string, string> = {};
  for (const step of point.steps) {
    const [method, path, body] = JSON.parse(JSON.stringify(step).replace(/\{(\w+)\}/g, (_, name) => ids[name]));
    const out = await call(method, "/api/solo" + path, headers, body);
    if (path === "/crew") ids.crew = out.id;
    if (out.job) ids.job = out.job.id;
    if (out.openEventId) ids.open = out.openEventId;
  }
  const story = await call("GET", "/api/solo", headers);
  return { story, headers, kinds: story.events.map((e: any) => e.kind) as string[], last: story.events.at(-1) };
}
type Played = Awaited<ReturnType<typeof play>>;

const EXPECTED: Record<string, (p: Played) => void | Promise<void>> = {
  "Before the first scene": ({ story }) => expect(story).toMatchObject({ events: [], crew: [{ name: "Vex", style: 3 }] }),
  "Job on offer": ({ story }) => expect(story.job).toMatchObject({ taken: null }),
  "Job taken, lie still held": ({ story, kinds }) => {
    expect(story.job.taken).toMatchObject({ surfaced: false });
    expect(kinds).not.toContain("scene");
  },
  "Scene waiting for its Check": ({ last }) => expect(last.kind).toBe("scene"),
  "A NO to accept or push": ({ story, last }) => {
    expect(last).toMatchObject({ kind: "query", data: { answer: "no", open: true } });
    expect(story).toMatchObject({ openEventId: last.id, reroll: { seq: last.seq } });
  },
  "A twist just fired": ({ last }) => expect(last.data.twist).toMatchObject({ meter: "survival" }),
  "Skill roll that fails": ({ story }) => expect(story).toMatchObject({ crew: [{ name: UNLUCKY }], openEventId: null }),
  "No Style left": ({ story }) => expect(story.crew[0].style).toBe(0),
  "System Edge armed": ({ story, last }) => {
    expect(last.kind).toBe("scene");
    expect(story).toMatchObject({ edge: 3, spendDue: false });
  },
  "System about to spend": ({ story }) => expect(story).toMatchObject({ edge: 5, spendDue: true }),
  "Last scene of a job": ({ story, kinds }) => {
    expect(story).toMatchObject({ openEventId: null, spendDue: false });
    expect(story.job.taken).toBeTruthy();
    expect(story.job.finished).toBeUndefined();
    expect(kinds.slice(-2)).toEqual(["scene", "query"]);
  },
  "Job finished, debrief next": ({ story, kinds }) => {
    expect(story.job.finished).toBeTruthy();
    expect(kinds).not.toContain("debrief");
  },
  "Rested, debrief next": ({ story, last }) => {
    expect(last).toMatchObject({ kind: "close", data: { emptied: 2 } });
    expect(story.job.finished).toBeTruthy();
    expect(story.edge).toBe(0);
  },
  "Back after a break": ({ story, last }) => {
    expect(story.stopLine).toMatch(/^On the stairs/);
    expect(story.stopSeq).toBe(last.seq);
  },
  "Debriefed, AP to spend": async ({ story, headers, last }) => {
    expect(last).toMatchObject({ kind: "debrief", data: { members: [{ name: "Vex", ap: 3, rep: 1 }] } });
    expect((await call("GET", "/api/character", { ...headers, "x-character": story.crew[0].id })).sheet).toMatchObject({ ap: "15", rep: "2" });
  },
  "Downtime scene": ({ story, last }) => {
    expect(last).toMatchObject({ kind: "scene", data: { downtime: true } });
    expect(story.edge).toBe(2);
  },
};

describe("test points", () => {
  it("each has a name of its own and a line here for its state", () => {
    expect(Object.keys(EXPECTED).sort()).toEqual(POINTS.map((p) => p.name).sort());
  });
  it.each(POINTS)("$name", async (point) => EXPECTED[point.name](await play(point)));

  it("are on the page only where TEST_POINTS is on", async () => {
    const page = (vars: object) => serveSoloPage({ ...env, ...vars } as Env).text();
    expect(await page({ TEST_POINTS: "on" })).toContain("var POINTS = [{");
    for (const vars of [{ TEST_POINTS: undefined }, { TEST_POINTS: "off" }]) expect(await page(vars)).toContain("var POINTS = [];");
  });

  it("are switched on for staging and never for production", () => {
    const { vars, env: envs } = JSON.parse(config.replace(/^\s*\/\/.*$/gm, ""));
    expect(vars).not.toHaveProperty("TEST_POINTS");
    expect(envs.staging.vars.TEST_POINTS).toBe("on");
  });

  it("the unlucky character fails new rolls only where they are on, and Pride rolls fair dice", async () => {
    const { story } = await play(POINTS.find((p) => p.name === "Skill roll that fails")!);
    const caller = { kind: "edit" as const, campaignId: story.id, characterId: story.crew[0].id };
    const roll = async (TEST_POINTS: string, more: object = {}) =>
      (await (await handleRolls(new Request(ORIGIN, { method: "POST", body: JSON.stringify({ label: "MELEE", dice: [12, 6], modifier: 0, ...more }) }), { ...env, TEST_POINTS } as Env, caller)).json()) as any;
    setRandomSource(() => 0.99);
    try {
      expect((await roll("on")).result).toMatchObject({ success: false, mishap: false });
      expect((await roll("off")).result.success).toBe(true);
      expect((await roll("on", { pride: true })).result.success).toBe(true);
    } finally {
      setRandomSource(null);
    }
  });
});
