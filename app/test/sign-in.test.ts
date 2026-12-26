import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { purgeSignIn } from "../src/account";
import { makeCampaign } from "./referee";

const ORIGIN = "https://terminal-state.test";
const tokenOf = (link: string) => new URL(link).hash.replace(/^#[a-z]+=/, "");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

type Mail = { from: string; to: string[]; subject: string; text: string };
let mails: Mail[];
let resendStatus: number;

// Stands in for Resend; nothing else in the Worker calls out.
beforeEach(async () => {
  await env.DB.batch(["saved_campaign", "sign_in_token", "session", "sign_in_send"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  mails = [];
  resendStatus = 200;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    expect(String(input)).toBe("https://api.resend.com/emails");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer test-key");
    expect(headers.get("user-agent")).toBeTruthy();
    if (resendStatus === 200) mails.push(JSON.parse(String(init?.body)) as Mail);
    return Response.json({ id: "1" }, { status: resendStatus });
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

type Who = { token?: string; cookie?: string; campaign?: string };
function api(method: string, path: string, who: Who = {}, body?: object) {
  return exports.default.fetch(`${ORIGIN}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(who.token ? { "x-link-token": who.token } : {}),
      ...(who.cookie ? { cookie: who.cookie } : {}),
      ...(who.campaign ? { "x-campaign": who.campaign } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const json = async (res: Promise<Response>) => (await res).json() as Promise<any>;
async function newCampaign(who: Who = {}, name = "Neon Rain") {
  const body = who.cookie ? await json(api("POST", "/api/campaigns", who, { name })) : await makeCampaign(name);
  return { gm: tokenOf(body.gmLink), join: tokenOf(body.joinLink) };
}
async function newAdventure(who: Who = {}) {
  const body = await json(api("POST", "/api/solo", who, { name: "Hollows" }));
  return tokenOf(body.link);
}
const mailToken = (mail: Mail) => {
  const m = new RegExp(`${ORIGIN}/#signin=([A-Za-z0-9_-]{22})\\n`).exec(mail.text);
  if (!m) throw new Error("no link in: " + mail.text);
  return m[1];
};
const ask = (email: unknown, who: Who = {}) => api("POST", "/api/sign-in/email", who, { email });
// Signs in as a browser would, and returns its cookie. token saves that Campaign on the way.
async function signIn(email: string, token?: string) {
  expect((await ask(email, { token })).status).toBe(202);
  const res = await api("POST", "/api/sign-in", { token: mailToken(mails.at(-1)!) });
  expect(res.status).toBe(200);
  return res.headers.get("set-cookie")!.split(";")[0];
}
const session = (cookie?: string) => json(api("GET", "/api/session", { cookie }));
const later = (ms: number) => vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + ms });

describe("Signing in", () => {
  it("emails a link that signs the browser in", async () => {
    expect(await session()).toEqual({ available: true, email: null, solo: false, referee: false, saved: [] });
    expect((await ask(" Ada@Example.com ")).status).toBe(202);
    expect(mails.map((m) => m.to)).toEqual([["ada@example.com"]]);
    const res = await api("POST", "/api/sign-in", { token: mailToken(mails[0]) });
    const set = res.headers.get("set-cookie")!;
    for (const part of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) expect(set).toContain(part);
    expect(await session(set.split(";")[0])).toEqual({ available: true, email: "ada@example.com", solo: true, referee: true, saved: [] });
  });

  it("the emailed link works once, for 15 minutes", async () => {
    await ask("ada@example.com");
    await ask("ada@example.com");
    const [first, second] = mails.map(mailToken);
    expect((await api("POST", "/api/sign-in", { token: first })).status).toBe(200);
    expect((await api("POST", "/api/sign-in", { token: first })).status).toBe(401);
    later(15 * MINUTE + 1);
    expect((await api("POST", "/api/sign-in", { token: second })).status).toBe(401);
    expect((await api("POST", "/api/sign-in")).status).toBe(401);
  });

  it("lasts 30 days, or until signing out", async () => {
    const one = await signIn("ada@example.com");
    const two = await signIn("ada@example.com");
    const out = await api("DELETE", "/api/session", { cookie: one });
    expect(out.status).toBe(204);
    expect(out.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await session(one)).email).toBeNull();
    expect((await session(two)).email).toBe("ada@example.com");
    later(30 * DAY + 1);
    expect((await session(two)).email).toBeNull();
  });

  it("refuses anything but one plain address", async () => {
    for (const email of ["", "nope", "a@b", "a@example.com, b@example.com", "A <a@example.com>", "a@example.com\nb", 7, null]) expect((await ask(email)).status).toBe(400);
    expect(mails).toHaveLength(0);
  });

  it("says so when the email cannot be sent", async () => {
    resendStatus = 500;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await ask("ada@example.com")).status).toBe(502);
  });
});

describe("Saving a Campaign", () => {
  it("happens by itself for one created while signed in", async () => {
    const cookie = await signIn("ada@example.com");
    await newCampaign({ cookie }, "Mine");
    await newCampaign({}, "Not mine");
    await newAdventure({ cookie });
    const { saved } = await session(cookie);
    expect(saved.map((s: any) => [s.name, s.kind]).sort()).toEqual([["Hollows", "solo"], ["Mine", "campaign"]]);
  });

  it("happens on signing in from its GM link, and only then", async () => {
    const { gm } = await newCampaign({}, "Secret plans");
    await ask("ada@example.com", { token: gm });
    // The address is unproven, so nothing a stranger typed may be in the email, nor the GM link.
    expect(JSON.stringify(mails[0])).not.toContain("Secret plans");
    expect(mails[0].text).not.toContain(gm);
    expect(await json(api("GET", "/api/saved", { token: gm }))).toEqual({ available: true, email: null, savedTo: null, mine: false });
    await api("POST", "/api/sign-in", { token: mailToken(mails[0]) });
    expect(await json(api("GET", "/api/saved", { token: gm }))).toMatchObject({ savedTo: "a***@example.com", mine: false });
  });

  it("works from a GM link or adventure link once signed in, and can be undone", async () => {
    const cookie = await signIn("ada@example.com");
    const solo = await newAdventure({ cookie });
    await api("DELETE", "/api/saved", { token: solo, cookie });
    for (const token of [(await newCampaign()).gm, solo]) {
      expect(await json(api("PUT", "/api/saved", { token, cookie }))).toEqual({ available: true, email: "ada@example.com", savedTo: "a***@example.com", mine: true });
      expect((await session(cookie)).saved).toHaveLength(1);
      expect(await json(api("DELETE", "/api/saved", { token, cookie }))).toMatchObject({ savedTo: null, mine: false });
      expect((await session(cookie)).saved).toHaveLength(0);
    }
  });

  it("cannot be taken over, or undone, by someone else with the GM link", async () => {
    const { gm } = await newCampaign();
    const ada = await signIn("ada@example.com", gm);
    const eve = await signIn("eve@example.com", gm); // signing in from the link does not take it either
    expect((await api("PUT", "/api/saved", { token: gm, cookie: eve })).status).toBe(409);
    expect((await api("DELETE", "/api/saved", { token: gm, cookie: eve })).status).toBe(409);
    expect((await session(eve)).saved).toHaveLength(0);
    expect((await session(ada)).saved).toHaveLength(1);
  });

  it("needs a GM or adventure link, and to be signed in", async () => {
    const { gm, join } = await newCampaign();
    const cookie = await signIn("ada@example.com");
    expect((await api("PUT", "/api/saved", { token: gm })).status).toBe(401);
    expect((await api("PUT", "/api/saved", { token: join, cookie })).status).toBe(401);
    expect((await api("PUT", "/api/saved", { cookie })).status).toBe(401);
    expect((await ask("ada@example.com", { token: join })).status).toBe(401);
  });
});

describe("Opening what is saved", () => {
  it("runs the Campaign as its GM without the GM link, and can replace a lost one", async () => {
    const { gm, join } = await newCampaign({}, "One");
    const cookie = await signIn("ada@example.com", gm);
    const campaign = (await session(cookie)).saved[0].id;
    const me = { cookie, campaign };
    expect(await json(api("GET", "/api/campaign", me))).toMatchObject({ name: "One" });
    const added = await json(api("POST", "/api/roster/characters", me));
    expect((await api("GET", `/api/roster/characters/${added.id}`, me)).status).toBe(200);
    expect((await api("GET", "/api/campaign", { token: gm })).status).toBe(200); // the link still works too

    const { gmLink } = await json(api("POST", "/api/reissue/gm", me));
    expect((await api("GET", "/api/campaign", { token: gm })).status).toBe(401);
    expect((await api("GET", "/api/campaign", { token: tokenOf(gmLink) })).status).toBe(200);
    expect((await api("GET", "/api/join", { token: join })).status).toBe(200);
    expect((await api("GET", "/api/campaign", me)).status).toBe(200);
  });

  it("opens a solo adventure, which never acts as a group Campaign", async () => {
    const cookie = await signIn("ada@example.com");
    await newAdventure({ cookie });
    const me = { cookie, campaign: (await session(cookie)).saved[0].id };
    expect(await json(api("GET", "/api/solo", me))).toMatchObject({ name: "Hollows" });
    expect((await api("PUT", "/api/solo/meters", me, { survival: 2 })).status).toBe(201);
    expect((await api("GET", "/api/campaign", me)).status).toBe(401);
    expect((await api("POST", "/api/reissue/gm", me)).status).toBe(401);
  });

  it("lets only listed addresses start a solo adventure", async () => {
    const start = async (cookie?: string) => (await api("POST", "/api/solo", { cookie }, { name: "Hollows" })).status;
    expect(await start()).toBe(401);
    const eve = await signIn("eve@example.com");
    expect((await session(eve)).solo).toBe(false);
    expect(await start(eve)).toBe(403);
    expect(await start(await signIn("ada@example.com"))).toBe(201);
  });

  it("lets only listed addresses create a Campaign, and leaves the Campaigns others already have alone", async () => {
    const create = (cookie?: string) => api("POST", "/api/campaigns", { cookie }, { name: "Neon Rain" });
    const count = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM campaign").first<{ n: number }>())!.n;
    const { gm, join } = await newCampaign();
    const before = await count();
    expect((await create()).status).toBe(401);
    const eve = await signIn("eve@example.com", gm);
    expect((await session(eve)).referee).toBe(false);
    const refused = await create(eve);
    expect(refused.status).toBe(403);
    expect(await json(Promise.resolve(refused))).toEqual({ error: "This email address is not on the list of Referees. Ask whoever runs this site to add it" });
    // The secret Referee link of an older Campaign does not let its holder create another.
    expect((await api("POST", "/api/campaigns", { token: gm, cookie: eve }, { name: "Neon Rain" })).status).toBe(403);
    expect(await count()).toBe(before);

    expect((await api("GET", "/api/roster", { cookie: eve, campaign: (await session(eve)).saved[0].id })).status).toBe(200);
    expect((await api("POST", "/api/join", { token: join })).status).toBe(201);

    // Being a Referee does not open solo play; being on the solo list is enough for both.
    const referee = await signIn("referee@example.com");
    expect(await session(referee)).toMatchObject({ solo: false, referee: true });
    expect((await create(referee)).status).toBe(201);
    expect((await create(await signIn("ada@example.com"))).status).toBe(201);
  });

  it("does not open a group Campaign as solo", async () => {
    const cookie = await signIn("ada@example.com");
    await newCampaign({ cookie });
    const campaign = (await session(cookie)).saved[0].id;
    expect((await api("GET", "/api/solo", { cookie, campaign })).status).toBe(401);
  });

  it("refuses everyone else", async () => {
    const ada = await signIn("ada@example.com");
    await newCampaign({ cookie: ada });
    const campaign = (await session(ada)).saved[0].id;
    const eve = await signIn("eve@example.com");
    for (const who of [{ campaign }, { campaign, cookie: eve }, { cookie: ada }, { campaign, cookie: "__Host-ts_session=nope" }]) {
      expect((await api("GET", "/api/roster", who)).status).toBe(401);
      expect((await api("POST", "/api/reissue/gm", who)).status).toBe(401);
    }
    // Forgetting it, or signing out, ends access at once.
    await api("DELETE", "/api/saved", { cookie: ada, campaign });
    expect((await api("GET", "/api/roster", { cookie: ada, campaign })).status).toBe(401);
  });

  it("a wrong link is refused even when signed in to that Campaign", async () => {
    const cookie = await signIn("ada@example.com");
    await newCampaign({ cookie });
    const campaign = (await session(cookie)).saved[0].id;
    expect((await api("GET", "/api/campaign", { cookie, campaign, token: "nope" })).status).toBe(401);
  });
});

describe("Limits", () => {
  it("sends an address three emails an hour", async () => {
    for (let i = 0; i < 3; i++) expect((await ask("ada@example.com")).status).toBe(202);
    expect((await ask("ada@example.com")).status).toBe(429);
    expect(mails).toHaveLength(3);
    later(60 * MINUTE + 1);
    expect((await ask("ada@example.com")).status).toBe(202);
  });

  it("sends 40 a day to new addresses, without saying so, and still reaches people with something saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await signIn("ada@example.com", (await newCampaign()).gm);
    for (let i = 0; i < 39; i++) await ask(`x${i}@example.com`);
    expect(mails).toHaveLength(40);
    expect((await ask("one-more@example.com")).status).toBe(202);
    expect(mails).toHaveLength(40);
    await ask("ada@example.com");
    expect(mails).toHaveLength(41);
  });
});

describe("Housekeeping", () => {
  it("purges what has expired and keeps what is saved", async () => {
    await signIn("ada@example.com", (await newCampaign()).gm);
    await ask("ada@example.com");
    const counts = async () =>
      Promise.all(["sign_in_token", "sign_in_send", "session", "saved_campaign"].map(async (t) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first<{ n: number }>())!.n));
    await purgeSignIn(env, Date.now());
    expect(await counts()).toEqual([1, 2, 1, 1]);
    await purgeSignIn(env, Date.now() + DAY + 1000);
    expect(await counts()).toEqual([0, 0, 1, 1]);
    await purgeSignIn(env, Date.now() + 30 * DAY + 1000);
    expect(await counts()).toEqual([0, 0, 0, 1]);
  });
});
