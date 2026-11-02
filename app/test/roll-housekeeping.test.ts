import { createExecutionContext, createScheduledController, waitOnExecutionContext } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";

const ORIGIN = "https://terminal-state.test";
const DAY = 86_400_000;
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

async function newCharacter(gm: string) {
  const made = (await (await api("POST", "/api/roster/characters", gm)).json()) as { id: string; editLink: string };
  return { id: made.id, edit: tokenOf(made.editLink) };
}

const makeRoll = (token: string, label: string) => api("POST", "/api/rolls", token, { label, dice: [8, 10], modifier: 0 });
const labels = async (token: string) =>
  ((await (await api("GET", "/api/rolls", token)).json()) as { rolls: { label: string }[] }).rolls.map((r) => r.label).sort();

async function runPurgeAt(time: number) {
  const ctx = createExecutionContext();
  await worker.scheduled(createScheduledController({ scheduledTime: new Date(time), cron: "17 3 * * *" }), env, ctx);
  await waitOnExecutionContext(ctx);
}

afterEach(() => vi.useRealTimers());

describe("Roll log housekeeping: clear", () => {
  it("the GM link clears the Campaign's roll log", async () => {
    const { gm, join } = await newCampaign();
    await makeRoll(gm, "one");
    await makeRoll(gm, "two");
    expect((await api("DELETE", "/api/rolls", gm)).status).toBe(204);
    expect(await labels(join)).toEqual([]);
  });

  it("Join and Edit links are refused and the log stays", async () => {
    const { gm, join } = await newCampaign();
    const c = await newCharacter(gm);
    await makeRoll(gm, "one");
    expect((await api("DELETE", "/api/rolls", join)).status).toBe(403);
    expect((await api("DELETE", "/api/rolls", c.edit)).status).toBe(403);
    expect(await labels(gm)).toEqual(["one"]);
  });

  it("clearing affects only that Campaign", async () => {
    const a = await newCampaign();
    const b = await newCampaign();
    await makeRoll(a.gm, "a-roll");
    await makeRoll(b.gm, "b-roll");
    await api("DELETE", "/api/rolls", a.gm);
    expect(await labels(a.gm)).toEqual([]);
    expect(await labels(b.gm)).toEqual(["b-roll"]);
  });
});

describe("Roll log housekeeping: purge", () => {
  it("the scheduled handler removes rolls older than 30 days and keeps newer ones", async () => {
    const { gm } = await newCampaign();
    const start = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start - 31 * DAY);
    await makeRoll(gm, "31 days old");
    vi.setSystemTime(start - 29 * DAY);
    await makeRoll(gm, "29 days old");
    vi.useRealTimers();
    await runPurgeAt(start);
    expect(await labels(gm)).toEqual(["29 days old"]);
  });
});
