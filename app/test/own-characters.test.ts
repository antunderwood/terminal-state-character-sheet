import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { hashToken, newToken } from "../src/tokens";
import { makeCampaign } from "./referee";

const ORIGIN = "https://terminal-state.test";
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

// The emailed link has its own tests (sign-in.test.ts), so a session is put in place directly.
async function signIn(email: string) {
  const token = newToken();
  await env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken(token), email, Date.now() + 60_000).run();
  return `__Host-ts_session=${token}`;
}
async function newCampaign(cookie: string | undefined, name: string) {
  const c = cookie ? await json(api("POST", "/api/campaigns", { cookie }, { name })) : await makeCampaign(name);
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
  await env.DB.batch(["saved_campaign", "session", "shelf"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});

describe("Listing the characters of an email address", () => {
  it("gives those in every Campaign and adventure saved to it, and no others", async () => {
    const ada = await signIn("ada@example.com");
    const group = await newCampaign(ada, "Neon Rain");
    const solo = await newAdventure(ada, "Hollows");
    const unsaved = await newCampaign(undefined, "Unsaved");
    const eves = await newCampaign(await signIn("referee@example.com"), "Eve's");
    const vex = await json(api("POST", "/api/roster/characters", { token: group.gm }, { sheet: VEX }));
    const joined = await json(api("POST", "/api/join", { token: group.join }, { sheet: { _v: 1, name: "A player's" } }));
    const okoro = await json(api("POST", "/api/solo/crew", { token: solo.token }, { sheet: OKORO }));
    for (const c of [unsaved, eves]) await api("POST", "/api/roster/characters", { token: c.gm }, { sheet: OKORO });

    const list = await own(ada);
    expect(list).toHaveLength(3);
    expect(list).toEqual(expect.arrayContaining([
      { id: vex.id, name: "Vex", concept: "Hacker", profession: "Decoder", campaignId: group.id, campaign: "Neon Rain", kind: "campaign", archived: false },
      { id: joined.id, name: "A player's", concept: null, profession: null, campaignId: group.id, campaign: "Neon Rain", kind: "campaign", archived: false },
      { id: okoro.id, name: "Okoro", concept: "Ghost", profession: null, campaignId: solo.id, campaign: "Hollows", kind: "solo", archived: false },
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
    const eve = await signIn("referee@example.com");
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
    const eves = await newCampaign(await signIn("referee@example.com"), "Eve's");
    expect((await api("POST", "/api/roster/characters", { cookie: ada, campaign: eves.id }, { from: id })).status).toBe(401);
  });
});

describe("Characters outside any Campaign", () => {
  const make = async (cookie: string, body?: unknown) => (await json(api("POST", "/api/characters", { cookie }, body))).id as string;

  it("are made by signing in alone, and listed first, without a Campaign appearing", async () => {
    const ada = await signIn("ada@example.com");
    const { gm } = await newCampaign(ada, "Neon Rain");
    await api("POST", "/api/roster/characters", { token: gm }, { sheet: OKORO });
    const [vex, blank] = await Promise.all([make(ada, { sheet: VEX }), make(ada)]); // both at once: still one shelf
    const list = await own(ada);
    expect(list.map((c) => c.kind)).toEqual(["shelf", "shelf", "campaign"]);
    expect(list.slice(0, 2).map((c) => c.id).sort()).toEqual([vex, blank].sort());
    expect(new Set(list.slice(0, 2).map((c) => c.campaignId)).size).toBe(1);
    expect((await json(api("GET", "/api/session", { cookie: ada }))).saved.map((c: any) => c.name)).toEqual(["Neon Rain"]);
    // Nor does its row open as one.
    expect((await api("GET", "/api/campaign", { cookie: ada, campaign: list[0].campaignId })).status).toBe(401);
  });

  it("load, save and roll like any character, for their owner only", async () => {
    const ada = await signIn("ada@example.com");
    const id = await make(ada);
    const me = { cookie: ada, character: id };
    expect(await json(api("GET", "/api/character", me))).toMatchObject({ sheet: {}, rev: 1, id });
    expect(await json(api("PUT", "/api/character", me, { sheet: VEX, baseRev: 1 }))).toEqual({ rev: 2 });
    expect(await own(ada)).toMatchObject([{ name: "Vex", concept: "Hacker" }]);
    expect((await api("GET", "/api/rolls", me)).status).toBe(200);
    for (const who of [{ character: id }, { cookie: await signIn("eve@example.com"), character: id }]) {
      expect((await api("GET", "/api/character", who)).status).toBe(401);
      expect((await api("PUT", "/api/character", who, { sheet: OKORO, overwrite: true })).status).toBe(401);
    }
    expect((await json(api("GET", "/api/character", me))).sheet).toEqual(VEX);
  });

  it("can be imported into a group and a solo adventure", async () => {
    const ada = await signIn("ada@example.com");
    const id = await make(ada, { sheet: VEX });
    const group = await newCampaign(ada, "Group");
    const solo = await newAdventure(ada, "Solo");
    const inGroup = await json(api("POST", "/api/roster/characters", { token: group.gm, cookie: ada }, { from: id }));
    expect((await json(api("GET", `/api/roster/characters/${inGroup.id}`, { token: group.gm }))).sheet).toEqual(VEX);
    const inSolo = await json(api("POST", "/api/solo/crew", { token: solo.token, cookie: ada }, { from: id }));
    expect(inSolo.crew).toMatchObject([{ name: "Vex" }]);
  });

  it("can be deleted and put back by their owner only, and not from a Campaign's list", async () => {
    const ada = await signIn("ada@example.com");
    const eve = await signIn("eve@example.com");
    await make(eve);
    const id = await make(ada, { sheet: VEX });
    const { gm } = await newCampaign(ada, "Neon Rain");
    const played = await json(api("POST", "/api/roster/characters", { token: gm }, { sheet: OKORO }));
    const remove = async (cookie: string | undefined, c: string) => (await api("DELETE", `/api/characters/${c}`, { cookie })).status;
    const restore = async (cookie: string | undefined, c: string) => (await api("POST", `/api/characters/${c}/restore`, { cookie })).status;
    expect([await remove(undefined, id), await remove(eve, id), await remove(ada, played.id)]).toEqual([401, 404, 404]);
    expect(await remove(ada, id)).toBe(204);
    expect((await own(ada)).map((c) => c.name)).toEqual(["Okoro"]);
    expect((await api("GET", "/api/character", { cookie: ada, character: id })).status).toBe(401);
    expect([await restore(eve, id), await restore(ada, id), await restore(ada, id)]).toEqual([404, 204, 404]);
    expect(await own(ada)).toHaveLength(2);
  });

  it("need signing in, and a sheet that passes the usual check", async () => {
    expect((await api("POST", "/api/characters")).status).toBe(401);
    const ada = await signIn("ada@example.com");
    expect((await api("POST", "/api/characters", { cookie: ada }, { sheet: { name: ["no"] } })).status).toBe(400);
    expect(await own(ada)).toEqual([]);
  });
});

describe("Copying or moving one from the start page", () => {
  const place = (cookie: string | undefined, id: string, to: unknown, move: unknown) => api("POST", `/api/characters/${id}/place`, { cookie }, { to, move });
  const stored = (id: string) => env.DB.prepare("SELECT campaign_id AS campaignId, sheet, name, health, rev, deleted_at IS NOT NULL AS gone FROM character WHERE id = ?").bind(id).first<any>();
  async function setUp() {
    const ada = await signIn("ada@example.com");
    const group = await newCampaign(ada, "Group");
    const solo = await newAdventure(ada, "Solo");
    const other = { group: await newCampaign(ada, "Group 2"), solo: await newAdventure(ada, "Solo 2") };
    const joined = await json(api("POST", "/api/join", { token: group.join }, { sheet: VEX }));
    const ids = {
      group: joined.id as string,
      solo: (await json(api("POST", "/api/solo/crew", { token: solo.token }, { sheet: VEX }))).id as string,
      shelf: (await json(api("POST", "/api/characters", { cookie: ada }, { sheet: VEX }))).id as string,
    };
    return { ada, group, solo, other, ids, edit: tokenOf(joined.editLink) };
  }

  for (const from of ["group", "solo", "shelf"] as const)
    for (const to of ["group", "solo", "shelf"] as const) {
      if (from === "shelf" && to === "shelf") continue;
      for (const move of [false, true])
        it(`${move ? "moves" : "copies"} the whole sheet from ${from} to ${to}`, async () => {
          const { ada, other, ids } = await setUp();
          const target = to === "shelf" ? "shelf" : other[to].id;
          const res = await place(ada, ids[from], target, move);
          expect(res.status).toBe(201);
          const { id } = (await res.json()) as { id: string };
          const row = await stored(id);
          expect(JSON.parse(row.sheet)).toEqual(VEX);
          expect(row).toMatchObject({ name: "Vex", health: 3, rev: 1, gone: 0 });
          expect((await own(ada)).find((c) => c.id === id)).toMatchObject(to === "shelf" ? { kind: "shelf" } : { campaignId: target });
          expect(await stored(ids[from])).toMatchObject({ gone: move ? 1 : 0 });
        });
    }

  it("lets a player's Edit link follow a move between Campaigns, but not a copy", async () => {
    const { ada, group, other, ids, edit } = await setUp();
    const opens = async () => (await json(api("GET", "/api/character", { token: edit }))).campaign?.name;
    await place(ada, ids.group, other.group.id, false);
    expect(await opens()).toBe("Group");
    await place(ada, ids.group, other.group.id, true);
    expect(await opens()).toBe("Group 2");
    // Put back from the trash, the original does not take the link again.
    expect((await api("POST", `/api/trash/characters/${ids.group}/restore`, { token: group.gm })).status).toBe(204);
    expect(await opens()).toBe("Group 2");
  });

  it("shuts a player's Edit link when the character leaves for solo play or the shelf", async () => {
    for (const to of ["solo", "shelf"] as const) {
      const { ada, other, ids, edit } = await setUp();
      await place(ada, ids.group, to === "shelf" ? to : other.solo.id, true);
      expect((await api("GET", "/api/character", { token: edit })).status).toBe(401);
    }
  });

  it("refuses what is not the person's own, at either end, and changes nothing", async () => {
    const { ada, group, other, ids } = await setUp();
    const eve = await signIn("referee@example.com");
    const eves = await newCampaign(eve, "Eve's");
    const count = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM character WHERE deleted_at IS NULL").first<{ n: number }>())!.n;
    const before = await count();
    const status = async (res: Promise<Response>) => (await res).status;
    expect(await status(place(undefined, ids.group, other.group.id, true))).toBe(401);
    expect(await status(place(eve, ids.group, eves.id, true))).toBe(404); // someone else's character
    expect(await status(place(ada, ids.group, eves.id, true))).toBe(404); // someone else's Campaign
    expect(await status(place(ada, ids.group, group.id, true))).toBe(400); // already there
    expect(await status(place(ada, ids.shelf, "shelf", true))).toBe(400);
    expect(await status(place(ada, ids.group, other.group.id, "yes"))).toBe(400);
    await api("PUT", `/api/saved/${other.group.id}`, { cookie: ada }, { state: "deleted" });
    expect(await status(place(ada, ids.group, other.group.id, true))).toBe(404);
    expect(await count()).toBe(before);
  });

  it("keeps to the size of a crew", async () => {
    const { ada, other, ids } = await setUp();
    for (let i = 0; i < 20; i++) expect((await place(ada, ids.shelf, other.solo.id, false)).status).toBe(201);
    expect((await place(ada, ids.shelf, other.solo.id, true)).status).toBe(409);
    expect(await stored(ids.shelf)).toMatchObject({ gone: 0 });
  });
});
