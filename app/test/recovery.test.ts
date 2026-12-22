import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { purgeRecovery } from "../src/recovery";

const ORIGIN = "https://terminal-state.test";
const tokenOf = (link: string) => new URL(link).hash.replace(/^#[a-z]+=/, "");
const MINUTE = 60_000;

type Mail = { from: string; to: string[]; subject: string; text: string };
let mails: Mail[];
let resendStatus: number;

// Stands in for Resend; nothing else in the Worker calls out.
beforeEach(async () => {
  await env.DB.batch(["recovery_token", "recovery_send", "recovery_email"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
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

function api(method: string, path: string, token?: string, body?: object) {
  return exports.default.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { ...(token ? { "x-link-token": token } : {}), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function newCampaign(name = "Neon Rain") {
  const body = (await (await api("POST", "/api/campaigns", undefined, { name })).json()) as { gmLink: string; joinLink: string };
  return { gm: tokenOf(body.gmLink), join: tokenOf(body.joinLink) };
}
const mailToken = (mail: Mail, kind: "confirm" | "recover") => {
  const m = new RegExp(`${ORIGIN}/#${kind}=([A-Za-z0-9_-]{22})\\n`).exec(mail.text);
  if (!m) throw new Error("no link in: " + mail.text);
  return m[1];
};
async function campaignWithEmail(email: string, name?: string) {
  const c = await newCampaign(name);
  expect((await api("PUT", "/api/recovery/email", c.gm, { email })).status).toBe(200);
  expect((await api("POST", "/api/recovery/confirm", mailToken(mails.pop()!, "confirm"))).status).toBe(200);
  return c;
}
// Asks for a sign-in email. The Worker sends it after answering, so wait for it.
async function requestMail(email: string) {
  const before = mails.length;
  expect((await api("POST", "/api/recovery/request", undefined, { email })).status).toBe(202);
  await vi.waitFor(() => expect(mails.length).toBe(before + 1));
  return mailToken(mails.at(-1)!, "recover");
}
// Long enough for an email that should not be sent to have been sent.
const settle = () => new Promise((r) => setTimeout(r, 100));
type SignIn = { session: string; campaigns: { id: string; name: string }[] };
const emailState = async (gm: string) => (await api("GET", "/api/recovery/email", gm)).json();
const later = (ms: number) => vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + ms });

describe("Saving a recovery email", () => {
  it("counts only once confirmed, and is shown masked", async () => {
    const { gm } = await newCampaign("Secret plans");
    expect(await emailState(gm)).toEqual({ available: true, email: null, pending: null });
    expect(await (await api("PUT", "/api/recovery/email", gm, { email: " Ada@Example.com " })).json()).toEqual({
      available: true, email: null, pending: "a***@example.com",
    });
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toEqual(["ada@example.com"]);
    // The address is unproven, so nothing a stranger typed may be in the email, nor the GM link.
    expect(JSON.stringify(mails[0])).not.toContain("Secret plans");
    expect(mails[0].text).not.toContain(gm);

    await api("POST", "/api/recovery/request", undefined, { email: "ada@example.com" });
    await settle();
    expect(mails).toHaveLength(1);

    const token = mailToken(mails[0], "confirm");
    expect((await api("POST", "/api/recovery/confirm", token)).status).toBe(200);
    expect((await api("POST", "/api/recovery/confirm", token)).status).toBe(401);
    expect(await emailState(gm)).toEqual({ available: true, email: "a***@example.com", pending: null });
  });

  it("keeps the old address until the new one is confirmed", async () => {
    const { gm } = await campaignWithEmail("old@example.com");
    await api("PUT", "/api/recovery/email", gm, { email: "new@example.org" });
    expect(await emailState(gm)).toMatchObject({ email: "o***@example.com", pending: "n***@example.org" });
    await api("POST", "/api/recovery/confirm", mailToken(mails.pop()!, "confirm"));
    expect(await emailState(gm)).toMatchObject({ email: "n***@example.org", pending: null });
  });

  it("a confirmation expires after a day, and a later one replaces it", async () => {
    const { gm } = await newCampaign();
    await api("PUT", "/api/recovery/email", gm, { email: "first@example.com" });
    await api("PUT", "/api/recovery/email", gm, { email: "second@example.com" });
    const [first, second] = mails.map((m) => mailToken(m, "confirm"));
    expect((await api("POST", "/api/recovery/confirm", first)).status).toBe(401);
    later(24 * 60 * MINUTE + 1);
    expect((await api("POST", "/api/recovery/confirm", second)).status).toBe(401);
    expect(await emailState(gm)).toMatchObject({ email: null, pending: null });
  });

  it("can be removed, with any confirmation still waiting", async () => {
    const { gm } = await campaignWithEmail("gone@example.com");
    await api("PUT", "/api/recovery/email", gm, { email: "waiting@example.com" });
    expect((await api("DELETE", "/api/recovery/email", gm)).status).toBe(204);
    expect(await emailState(gm)).toMatchObject({ email: null, pending: null });
    expect((await api("POST", "/api/recovery/confirm", mailToken(mails.pop()!, "confirm"))).status).toBe(401);
  });

  it("needs a GM link and a plausible address", async () => {
    const { gm, join } = await newCampaign();
    for (const method of ["GET", "PUT", "DELETE"]) {
      expect((await api(method, "/api/recovery/email", undefined, method === "PUT" ? { email: "a@example.com" } : undefined)).status).toBe(401);
      expect((await api(method, "/api/recovery/email", join, method === "PUT" ? { email: "a@example.com" } : undefined)).status).toBe(403);
    }
    for (const email of ["", "nope", "a@b", "a@example.com, b@example.com", "A <a@example.com>", "a@example.com\nb", 7, null])
      expect((await api("PUT", "/api/recovery/email", gm, { email } as object)).status).toBe(400);
    expect(mails).toHaveLength(0);
  });

  it("says so when the email cannot be sent, and leaves nothing waiting", async () => {
    const { gm } = await newCampaign();
    resendStatus = 500;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await api("PUT", "/api/recovery/email", gm, { email: "a@example.com" })).status).toBe(502);
    expect(await emailState(gm)).toMatchObject({ pending: null });
  });
});

describe("Recovering a GM link", () => {
  it("lists only the address's Campaigns and replaces the chosen GM link", async () => {
    const one = await campaignWithEmail("ada@example.com", "One");
    const two = await campaignWithEmail("ada@example.com", "Two");
    const other = await campaignWithEmail("bob@example.com", "Other");
    const token = await requestMail("ADA@example.com");
    for (const c of [one, two]) expect(mails.at(-1)!.text).not.toContain(c.gm);

    const signedIn = await api("POST", "/api/recovery/sign-in", token);
    expect(signedIn.status).toBe(200);
    const { session, campaigns } = (await signedIn.json()) as SignIn;
    expect(campaigns.map((c) => c.name).sort()).toEqual(["One", "Two"]);
    expect((await api("GET", "/api/campaign", one.gm)).status).toBe(200); // nothing changes until asked

    const id = campaigns.find((c) => c.name === "One")!.id;
    const res = await api("POST", `/api/recovery/campaigns/${id}/gm-link`, session);
    expect(res.status).toBe(200);
    const { gmLink } = (await res.json()) as { gmLink: string };
    expect(gmLink).toMatch(new RegExp(`^${ORIGIN}/#gm=[A-Za-z0-9_-]{22}$`));
    expect(await (await api("GET", "/api/campaign", tokenOf(gmLink))).json()).toMatchObject({ name: "One" });
    expect((await api("GET", "/api/campaign", one.gm)).status).toBe(401);
    expect((await api("GET", "/api/join", one.join)).status).toBe(200);
    expect((await api("GET", "/api/campaign", two.gm)).status).toBe(200);
    expect((await api("GET", "/api/campaign", other.gm)).status).toBe(200);
  });

  it("refuses another address's Campaign", async () => {
    await campaignWithEmail("ada@example.com");
    const bob = await campaignWithEmail("bob@example.com");
    const bobs = (await (await api("POST", "/api/recovery/sign-in", await requestMail("bob@example.com"))).json()) as SignIn;
    const adas = (await (await api("POST", "/api/recovery/sign-in", await requestMail("ada@example.com"))).json()) as SignIn;
    expect((await api("POST", `/api/recovery/campaigns/${bobs.campaigns[0].id}/gm-link`, adas.session)).status).toBe(404);
    expect((await api("GET", "/api/campaign", bob.gm)).status).toBe(200);
  });

  it("the emailed link works once, for 15 minutes, and so does the page it opens", async () => {
    await campaignWithEmail("ada@example.com");
    const token = await requestMail("ada@example.com");
    const { session, campaigns } = (await (await api("POST", "/api/recovery/sign-in", token)).json()) as SignIn;
    expect((await api("POST", "/api/recovery/sign-in", token)).status).toBe(401);
    // Neither token stands in for the other, or for a GM link.
    const unused = await requestMail("ada@example.com");
    expect((await api("POST", `/api/recovery/campaigns/${campaigns[0].id}/gm-link`, unused)).status).toBe(401);
    expect((await api("POST", "/api/recovery/sign-in", session)).status).toBe(401);
    expect((await api("GET", "/api/campaign", session)).status).toBe(401);
    later(15 * MINUTE + 1);
    expect((await api("POST", "/api/recovery/sign-in", unused)).status).toBe(401);
    expect((await api("POST", `/api/recovery/campaigns/${campaigns[0].id}/gm-link`, session)).status).toBe(401);
  });

  it("stops at once for a Campaign whose recovery email was removed", async () => {
    const { gm } = await campaignWithEmail("ada@example.com");
    const { session, campaigns } = (await (await api("POST", "/api/recovery/sign-in", await requestMail("ada@example.com"))).json()) as SignIn;
    await api("DELETE", "/api/recovery/email", gm);
    expect((await api("POST", `/api/recovery/campaigns/${campaigns[0].id}/gm-link`, session)).status).toBe(404);
  });

  it("answers the same for a known and an unknown address, and emails only the known one", async () => {
    await campaignWithEmail("ada@example.com");
    const unknown = await api("POST", "/api/recovery/request", undefined, { email: "stranger@example.com" });
    await settle();
    expect(mails).toHaveLength(0);
    const known = await api("POST", "/api/recovery/request", undefined, { email: "ada@example.com" });
    expect([known.status, await known.text()]).toEqual([unknown.status, await unknown.text()]);
    await vi.waitFor(() => expect(mails).toHaveLength(1));
  });
});

describe("Limits", () => {
  it("sends an address three sign-in emails an hour, with the same answer after that", async () => {
    await campaignWithEmail("ada@example.com");
    for (let i = 0; i < 3; i++) await requestMail("ada@example.com");
    expect((await api("POST", "/api/recovery/request", undefined, { email: "ada@example.com" })).status).toBe(202);
    await settle();
    expect(mails).toHaveLength(3);
    later(60 * MINUTE + 1);
    await requestMail("ada@example.com");
  });

  it("sends an address three confirmations an hour across Campaigns, without using up its sign-in emails", async () => {
    await campaignWithEmail("ada@example.com");
    const strangers = await Promise.all([newCampaign(), newCampaign(), newCampaign()]);
    const statuses = [];
    for (const c of strangers) statuses.push((await api("PUT", "/api/recovery/email", c.gm, { email: "ada@example.com" })).status);
    expect(statuses).toEqual([200, 200, 429]);
    await requestMail("ada@example.com");
  });

  it("sends five confirmations a day for one Campaign", async () => {
    const { gm } = await newCampaign();
    for (let i = 0; i < 5; i++) expect((await api("PUT", "/api/recovery/email", gm, { email: `a${i}@example.com` })).status).toBe(200);
    expect((await api("PUT", "/api/recovery/email", gm, { email: "a5@example.com" })).status).toBe(429);
  });

  it("sends 40 confirmations a day in all, leaving room for sign-in emails", async () => {
    await campaignWithEmail("ada@example.com");
    for (let i = 0; i < 39; i++) {
      if (i % 5 === 0) var c = await newCampaign();
      expect((await api("PUT", "/api/recovery/email", c!.gm, { email: `x${i}@example.com` })).status).toBe(200);
    }
    expect((await api("PUT", "/api/recovery/email", (await newCampaign()).gm, { email: "last@example.com" })).status).toBe(429);
    await requestMail("ada@example.com");
  });
});

describe("Housekeeping", () => {
  it("purges expired tokens and day-old send records, and keeps confirmed addresses", async () => {
    const { gm } = await campaignWithEmail("ada@example.com");
    await requestMail("ada@example.com");
    await api("PUT", "/api/recovery/email", gm, { email: "new@example.com" });
    await purgeRecovery(env, Date.now());
    const count = async (table: string) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;
    expect([await count("recovery_token"), await count("recovery_send")]).toEqual([2, 3]);
    await purgeRecovery(env, Date.now() + 24 * 60 * MINUTE + 1000);
    expect([await count("recovery_token"), await count("recovery_send"), await count("recovery_email")]).toEqual([0, 0, 1]);
  });
});
