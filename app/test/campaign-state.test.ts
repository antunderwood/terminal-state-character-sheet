import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { hashToken, newToken } from "../src/tokens";
import { purgeTrash } from "../src/trash";

const ORIGIN = "https://terminal-state.test";
const DAY = 86_400_000;
const tokenOf = (link: string) => new URL(link).hash.replace(/^#[a-z]+=/, "");

type Who = { token?: string; cookie?: string; campaign?: string; character?: string };
const api = (method: string, path: string, who: Who = {}, body?: unknown) =>
  exports.default.fetch(`${ORIGIN}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(who.token ? { "x-link-token": who.token } : {}),
      ...(who.cookie ? { cookie: who.cookie } : {}),
      ...(who.campaign ? { "x-campaign": who.campaign } : {}),
      ...(who.character ? { "x-character": who.character } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const json = async (res: Promise<Response>) => (await res).json() as Promise<any>;
const status = async (res: Promise<Response>) => (await res).status;

async function signIn(email: string) {
  const token = newToken();
  await env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken(token), email, Date.now() + 60_000).run();
  return `__Host-ts_session=${token}`;
}
const sheet = { _v: 1, name: "Vex" };
// A Campaign with a player's character, and a solo adventure with a crew member and a view-only link.
async function setUp(cookie: string) {
  const c = await json(api("POST", "/api/campaigns", { cookie }, { name: "Neon Rain" }));
  const group = { gm: tokenOf(c.gmLink), join: tokenOf(c.joinLink), id: "", edit: "", character: "" };
  group.id = (await json(api("GET", "/api/campaign", { token: group.gm }))).id;
  const joined = await json(api("POST", "/api/join", { token: group.join }, { sheet }));
  group.edit = tokenOf(joined.editLink);
  group.character = joined.id;
  const token = tokenOf((await json(api("POST", "/api/solo", { cookie }, { name: "Hollows" }))).link);
  const crew = await json(api("POST", "/api/solo/crew", { token }, { sheet }));
  const view = tokenOf((await json(api("PUT", "/api/solo/share", { token }, { on: true }))).viewLink);
  const solo = { token, view, character: crew.id as string, id: (await json(api("GET", "/api/solo", { token }))).id as string };
  return { group, solo };
}
const setState = (cookie: string | undefined, id: string, state: unknown) => status(api("PUT", `/api/saved/${id}`, { cookie }, { state }));
const saved = async (cookie: string) => (await json(api("GET", "/api/session", { cookie }))).saved as any[];
const names = async (cookie: string) => ((await json(api("GET", "/api/characters", { cookie }))).characters as any[]).map((c) => [c.campaign, c.archived]);

// What each way in answers, for a group Campaign and a solo adventure.
const doors = async (cookie: string, { group, solo }: Awaited<ReturnType<typeof setUp>>) => ({
  group: await Promise.all([
    status(api("GET", "/api/campaign", { token: group.gm })),
    status(api("GET", "/api/campaign", { cookie, campaign: group.id })),
    status(api("GET", "/api/join", { token: group.join })),
    status(api("GET", "/api/character", { token: group.edit })),
    status(api("GET", "/api/rolls", { token: group.edit })),
    status(api("GET", "/api/saved", { token: group.gm })),
  ]),
  solo: await Promise.all([
    status(api("GET", "/api/solo", { token: solo.token })),
    status(api("GET", "/api/solo", { cookie, campaign: solo.id })),
    status(api("GET", "/api/solo/view", { token: solo.view })),
    status(api("GET", "/api/character", { token: solo.token, character: solo.character })),
    status(api("GET", "/api/character", { cookie, campaign: solo.id, character: solo.character })),
    status(api("GET", "/api/saved", { token: solo.token })),
  ]),
});
const all = (n: number) => Array(6).fill(n);

beforeEach(async () => {
  await env.DB.batch(["saved_campaign", "session", "shelf"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});

describe("Archiving", () => {
  it("only marks it for the list, and can be undone", async () => {
    const ada = await signIn("ada@example.com");
    const made = await setUp(ada);
    expect(await setState(ada, made.group.id, "archived")).toBe(204);
    expect(await setState(ada, made.solo.id, "archived")).toBe(204);
    expect((await saved(ada)).map((c) => [typeof c.archivedAt, c.deletedAt, c.characters])).toEqual([["number", null, 1], ["number", null, 1]]);
    expect(await doors(ada, made)).toEqual({ group: all(200), solo: all(200) });
    expect((await names(ada)).sort()).toEqual([["Hollows", true], ["Neon Rain", true]]);
    expect(await setState(ada, made.group.id, "active")).toBe(204);
    expect((await saved(ada)).find((c) => c.id === made.group.id).archivedAt).toBeNull();
  });
});

describe("Deleting", () => {
  it("shuts every way in, and putting it back opens them all again", async () => {
    const ada = await signIn("ada@example.com");
    const made = await setUp(ada);
    expect(await doors(ada, made)).toEqual({ group: all(200), solo: all(200) });
    expect(await setState(ada, made.group.id, "deleted")).toBe(204);
    expect(await doors(ada, made)).toEqual({ group: all(401), solo: all(200) }); // the other one is not touched
    expect(await setState(ada, made.solo.id, "deleted")).toBe(204);
    expect(await doors(ada, made)).toEqual({ group: all(401), solo: all(401) });
    expect(await names(ada)).toEqual([]);
    expect(await status(api("POST", "/api/characters", { cookie: ada }, { from: made.group.character }))).toBe(404);
    expect((await saved(ada)).every((c) => typeof c.deletedAt === "number")).toBe(true);

    for (const { id } of [made.group, made.solo]) expect(await setState(ada, id, "active")).toBe(204);
    expect(await doors(ada, made)).toEqual({ group: all(200), solo: all(200) });
    expect(await names(ada)).toHaveLength(2);
  });

  it("keeps its first date when asked twice, and stays archived if it was", async () => {
    const ada = await signIn("ada@example.com");
    const { group } = await setUp(ada);
    await setState(ada, group.id, "archived");
    await setState(ada, group.id, "deleted");
    await env.DB.prepare("UPDATE campaign SET deleted_at = 1000 WHERE id = ?").bind(group.id).run();
    await setState(ada, group.id, "deleted");
    expect((await saved(ada)).find((c) => c.id === group.id)).toMatchObject({ deletedAt: 1000, archivedAt: expect.any(Number) });
  });

  it("is only for the person whose list it is on", async () => {
    const ada = await signIn("ada@example.com");
    const { group } = await setUp(ada);
    const eve = await signIn("eve@example.com");
    for (const state of ["archived", "deleted"]) {
      expect(await setState(undefined, group.id, state)).toBe(401);
      expect(await setState(eve, group.id, state)).toBe(404);
      expect(await status(api("PUT", `/api/saved/${group.id}`, { token: group.gm }, { state }))).toBe(401); // a GM link is not enough
    }
    for (const state of ["gone", undefined, 1]) expect(await setState(ada, group.id, state)).toBe(400);
    expect((await saved(ada)).every((c) => c.archivedAt === null && c.deletedAt === null)).toBe(true);
  });
});

describe("The purge", () => {
  it("removes a Campaign and an adventure deleted over 30 days ago with everything in them, and nothing else", async () => {
    const ada = await signIn("ada@example.com");
    const gone = await setUp(ada);
    const kept = await setUp(ada);
    const recent = await setUp(ada);
    for (const { group, solo } of [gone, kept, recent]) {
      const { id } = await json(api("POST", "/api/scenarios", { token: group.gm }, { name: "One", participants: [group.character] }));
      expect(await status(api("POST", `/api/scenarios/${id}/start`, { token: group.gm }))).toBe(200);
      // One row in each remaining table, so that a table the purge forgets makes it fail or leave something behind.
      await env.DB.batch([
        env.DB.prepare("INSERT INTO roll (id, campaign_id, roller, label, request, result, created_at) VALUES (?, ?, 'a', 'b', '{}', '{}', 0)").bind(crypto.randomUUID(), group.id),
        env.DB.prepare("INSERT INTO sign_in_token (token_hash, email, campaign_id, expires_at) VALUES (?, 'x', ?, 0)").bind(crypto.randomUUID(), group.id),
        env.DB.prepare("INSERT INTO solo_event (id, campaign_id, seq, kind, data, created_at) VALUES (?, ?, 99, 'scene', '{}', 0)").bind(crypto.randomUUID(), solo.id),
        env.DB.prepare("INSERT INTO solo_note (campaign_id, after_seq, content, rev, updated_at) VALUES (?, 99, '{}', 1, 0)").bind(solo.id),
        env.DB.prepare("INSERT INTO solo_item (id, campaign_id, list, text, created_at) VALUES (?, ?, 'cast', 'a', 0)").bind(crypto.randomUUID(), solo.id),
        env.DB.prepare("INSERT INTO solo_aid (id, campaign_id, kind, data, created_at) VALUES (?, ?, 'track', '{}', 0)").bind(crypto.randomUUID(), solo.id),
        env.DB.prepare("INSERT INTO solo_removed (id, campaign_id, data, created_at) VALUES (?, ?, '{}', 0)").bind(crypto.randomUUID(), solo.id),
      ]);
    }
    const now = Date.now();
    const age = (id: string, days: number) => env.DB.prepare("UPDATE campaign SET deleted_at = ? WHERE id = ?").bind(now - days * DAY, id).run();
    for (const x of [gone.group, gone.solo]) await age(x.id, 31);
    for (const x of [recent.group, recent.solo]) await age(x.id, 29);

    const { results: tables } = await env.DB.prepare("SELECT m.name AS name FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name = 'campaign_id'").all<{ name: string }>();
    expect(tables.length).toBeGreaterThan(10);
    const count = async (sets: { group: { id: string }; solo: { id: string } }) => {
      const n: Record<string, number> = {};
      for (const { name } of tables) n[name] = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${name} WHERE campaign_id IN (?, ?)`).bind(sets.group.id, sets.solo.id).first<{ n: number }>())!.n;
      n.campaign = (await env.DB.prepare("SELECT COUNT(*) AS n FROM campaign WHERE id IN (?, ?)").bind(sets.group.id, sets.solo.id).first<{ n: number }>())!.n;
      return n;
    };
    const before = await count(kept);
    for (const [table, n] of Object.entries(before)) if (table !== "shelf") expect(n, table).toBeGreaterThan(0);

    await purgeTrash(env, now);
    expect(Object.values(await count(gone)).every((n) => n === 0)).toBe(true);
    expect(await count(kept)).toEqual(before);
    expect(await count(recent)).toEqual(before);
    expect(await setState(ada, gone.group.id, "active")).toBe(404);
    expect(await setState(ada, recent.group.id, "active")).toBe(204);
  });
});

describe("Changing the name", () => {
  it("is for a GM or the adventure's owner, by link or signed in, and every link then shows it", async () => {
    const cookie = await signIn("ada@example.com");
    const { group, solo } = await setUp(cookie);
    expect(await json(api("PUT", "/api/campaign/name", { cookie, campaign: group.id }, { name: "  Acid Rain " }))).toEqual({ name: "Acid Rain" });
    expect((await json(api("GET", "/api/join", { token: group.join }))).name).toBe("Acid Rain");
    expect(await status(api("PUT", "/api/campaign/name", { token: group.gm }, { name: "Hard Rain" }))).toBe(200);
    expect((await json(api("GET", "/api/character", { token: group.edit }))).campaign.name).toBe("Hard Rain");
    expect(await status(api("PUT", "/api/solo/name", { cookie, campaign: solo.id }, { name: "Deep Hollows" }))).toBe(200);
    expect((await json(api("GET", "/api/solo/view", { token: solo.view }))).name).toBe("Deep Hollows");
    expect((await saved(cookie)).map((c) => c.name).sort()).toEqual(["Deep Hollows", "Hard Rain"]);
  });

  it("refuses players, viewers, other people and names that do not fit", async () => {
    const cookie = await signIn("ada@example.com");
    const { group, solo } = await setUp(cookie);
    const eve = await signIn("eve@example.com");
    const group_ = (who: Who, name: unknown = "X") => status(api("PUT", "/api/campaign/name", who, { name }));
    const solo_ = (who: Who, name: unknown = "X") => status(api("PUT", "/api/solo/name", who, { name }));
    expect(await Promise.all([group_({ token: group.join }), group_({ token: group.edit }), group_({ cookie: eve, campaign: group.id }), group_({})])).toEqual([403, 403, 401, 401]);
    expect(await Promise.all([solo_({ token: solo.view }), solo_({ cookie: eve, campaign: solo.id })])).toEqual([401, 401]);
    for (const name of ["", "  ", "x".repeat(101), 5]) expect([await group_({ token: group.gm }, name), await solo_({ token: solo.token }, name)]).toEqual([400, 400]);
    expect((await saved(cookie)).map((c) => c.name).sort()).toEqual(["Hollows", "Neon Rain"]);
  });
});
