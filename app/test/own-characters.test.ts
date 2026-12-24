import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { hashToken, newToken } from "../src/tokens";

const ORIGIN = "https://terminal-state.test";
const tokenOf = (link: string) => new URL(link).hash.replace(/^#[a-z]+=/, "");

type Who = { token?: string; cookie?: string; campaign?: string };
const api = (method: string, path: string, who: Who = {}, body?: unknown) =>
  exports.default.fetch(`${ORIGIN}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(who.token ? { "x-link-token": who.token } : {}),
      ...(who.cookie ? { cookie: who.cookie } : {}),
      ...(who.campaign ? { "x-campaign": who.campaign } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const json = async (res: Promise<Response>) => (await res).json() as Promise<any>;

// The emailed link has its own tests (sign-in.test.ts), so a session is put in place directly.
async function signIn(email: string) {
  const token = newToken();
  await env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken(token), email, Date.now() + 60_000).run();
  return `__Host-ts_session=${token}`;
}
async function newCampaign(cookie: string | undefined, name: string) {
  const c = await json(api("POST", "/api/campaigns", { cookie }, { name }));
  const gm = tokenOf(c.gmLink);
  return { gm, join: tokenOf(c.joinLink), id: (await json(api("GET", "/api/campaign", { token: gm }))).id as string };
}
async function newAdventure(cookie: string, name: string) {
  const token = tokenOf((await json(api("POST", "/api/solo", { cookie }, { name }))).link);
  return { token, id: (await json(api("GET", "/api/solo", { token }))).id as string };
}
const own = async (cookie?: string) => (await json(api("GET", "/api/characters", { cookie }))).characters as any[];

// In play: hurt, Wounded, 2 Style, notes, a hand-edited field and the builder's state. All of it must survive a copy.
const VEX = { _v: 1, name: "Vex", co: "Hacker", pr: "Decoder", hp: "4", hpt0: true, rs: "3", fw: "2", rep: "2", bodyc: true, st0: true, st1: true, notes: "Owes Okoro", _ov: ["hp"], _b: { s: 3 } };
const OKORO = { _v: 1, name: "Okoro", co: "Ghost" };

beforeEach(async () => {
  await env.DB.batch(["saved_campaign", "session"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});

describe("Listing the characters of an email address", () => {
  it("gives those in every Campaign and adventure saved to it, and no others", async () => {
    const ada = await signIn("ada@example.com");
    const group = await newCampaign(ada, "Neon Rain");
    const solo = await newAdventure(ada, "Hollows");
    const unsaved = await newCampaign(undefined, "Unsaved");
    const eves = await newCampaign(await signIn("eve@example.com"), "Eve's");
    const vex = await json(api("POST", "/api/roster/characters", { token: group.gm }, { sheet: VEX }));
    const joined = await json(api("POST", "/api/join", { token: group.join }, { sheet: { _v: 1, name: "A player's" } }));
    const okoro = await json(api("POST", "/api/solo/crew", { token: solo.token }, { sheet: OKORO }));
    for (const c of [unsaved, eves]) await api("POST", "/api/roster/characters", { token: c.gm }, { sheet: OKORO });

    const list = await own(ada);
    expect(list).toHaveLength(3);
    expect(list).toEqual(expect.arrayContaining([
      { id: vex.id, name: "Vex", concept: "Hacker", profession: "Decoder", campaignId: group.id, campaign: "Neon Rain", kind: "campaign" },
      { id: joined.id, name: "A player's", concept: null, profession: null, campaignId: group.id, campaign: "Neon Rain", kind: "campaign" },
      { id: okoro.id, name: "Okoro", concept: "Ghost", profession: null, campaignId: solo.id, campaign: "Hollows", kind: "solo" },
    ]));
  });

  it("leaves out deleted characters", async () => {
    const ada = await signIn("ada@example.com");
    const { gm } = await newCampaign(ada, "Neon Rain");
    const { id } = await json(api("POST", "/api/roster/characters", { token: gm }, { sheet: VEX }));
    await api("DELETE", `/api/roster/characters/${id}`, { token: gm });
    expect(await own(ada)).toEqual([]);
  });

  it("is empty when signed out", async () => {
    await newCampaign(await signIn("ada@example.com"), "Neon Rain");
    expect(await json(api("GET", "/api/characters"))).toEqual({ email: null, characters: [] });
  });
});

describe("Importing one of them somewhere else", () => {
  // Each place characters live, with how to add one there and how to read a sheet back.
  async function places(cookie: string) {
    const group = await newCampaign(cookie, "Group");
    const solo = await newAdventure(cookie, "Solo");
    return {
      group: { path: "/api/roster/characters", who: { cookie, campaign: group.id }, read: (id: string) => json(api("GET", `/api/roster/characters/${id}`, { token: group.gm })) },
      solo: {
        path: "/api/solo/crew",
        who: { cookie, campaign: solo.id },
        read: (id: string) => json(exports.default.fetch(`${ORIGIN}/api/character`, { headers: { "x-link-token": solo.token, "x-character": id } })),
      },
    };
  }

  for (const [from, to] of [["group", "solo"], ["solo", "group"], ["group", "group"], ["solo", "solo"]] as const) {
    it(`copies the whole sheet from ${from} to ${to}, as a separate character`, async () => {
      const ada = await signIn("ada@example.com");
      const a = (await places(ada))[from];
      const b = (await places(ada))[to];
      const { id } = await json(api("POST", a.path, a.who, { sheet: VEX }));
      const res = await api("POST", b.path, b.who, { from: id });
      expect(res.status).toBe(201);
      const copy = ((await res.json()) as { id: string }).id;
      expect(copy).not.toBe(id);
      expect(await b.read(copy)).toMatchObject({ sheet: VEX, rev: 1 });
      expect(await a.read(id)).toMatchObject({ sheet: VEX, rev: 1 }); // the original is untouched
      expect((await own(ada)).filter((c) => c.name === "Vex" && c.concept === "Hacker")).toHaveLength(2);
    });
  }

  it("keeps later changes apart", async () => {
    const ada = await signIn("ada@example.com");
    const { group, solo } = await places(ada);
    const { id } = await json(api("POST", group.path, group.who, { sheet: VEX }));
    const copy = await json(api("POST", solo.path, solo.who, { from: id }));
    expect(copy.crew).toMatchObject([{ name: "Vex", health: 3, style: 2 }]);
    await api("POST", `/api/solo/crew/${copy.id}/style`, solo.who);
    expect((await solo.read(copy.id)).sheet.st1).toBe(false);
    expect((await group.read(id)).sheet.st1).toBe(true);
  });

  it("lets a signed-in player bring one to someone else's Campaign by its Join link", async () => {
    const ada = await signIn("ada@example.com");
    const { solo } = await places(ada);
    const { id } = await json(api("POST", solo.path, solo.who, { sheet: VEX }));
    const theirs = await newCampaign(undefined, "Theirs");
    const made = await json(api("POST", "/api/join", { token: theirs.join, cookie: ada }, { from: id }));
    expect((await json(api("GET", "/api/character", { token: tokenOf(made.editLink) }))).sheet).toEqual(VEX);
  });

  it("refuses a character that is not the person's own, deleted or missing, and creates nothing", async () => {
    const ada = await signIn("ada@example.com");
    const eve = await signIn("eve@example.com");
    const mine = await newCampaign(eve, "Eve's");
    const { group } = await places(ada);
    const { id } = await json(api("POST", group.path, group.who, { sheet: VEX }));
    const tries = async (cookie: string | undefined, from: unknown) => (await api("POST", "/api/roster/characters", { token: mine.gm, cookie }, { from })).status;
    expect(await tries(eve, id)).toBe(404); // someone else's
    expect(await tries(undefined, id)).toBe(404); // signed out: the GM link alone does not reach other Campaigns
    for (const from of ["nope", 7, null, {}]) expect(await tries(eve, from)).toBe(404);
    await api("DELETE", `/api/roster/characters/${id}`, group.who);
    expect((await api("POST", group.path, group.who, { from: id })).status).toBe(404);
    expect(await own(eve)).toEqual([]);
  });

  it("still needs the right to add to the place it goes to", async () => {
    const ada = await signIn("ada@example.com");
    const { group } = await places(ada);
    const { id } = await json(api("POST", group.path, group.who, { sheet: VEX }));
    const eves = await newCampaign(await signIn("eve@example.com"), "Eve's");
    expect((await api("POST", "/api/roster/characters", { cookie: ada, campaign: eves.id }, { from: id })).status).toBe(401);
  });
});
