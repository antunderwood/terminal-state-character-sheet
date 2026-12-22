import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const ORIGIN = "https://terminal-state.test";
const tokenOf = (link: string) => new URL(link).hash.replace(/^#[a-z]+=/, "");

async function api(method: string, path: string, token?: string, body?: object) {
  const res = await exports.default.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { ...(token ? { "x-link-token": token } : {}), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}
async function newCampaign() {
  const { body } = await api("POST", "/api/campaigns", undefined, { name: "Neon Rain" });
  return { gm: tokenOf(body.gmLink), join: tokenOf(body.joinLink), joinLink: body.joinLink as string };
}
const shownLink = async (gm: string) => (await api("GET", "/api/campaign", gm)).body.joinLink;

describe("The Join link on the GM dashboard", () => {
  it("can be read again with the GM link", async () => {
    const { gm, joinLink } = await newCampaign();
    expect(await shownLink(gm)).toBe(joinLink);
    expect(await shownLink(gm)).toBe(joinLink);
  });

  it("is the new one after it is replaced", async () => {
    const { gm, joinLink } = await newCampaign();
    const fresh = (await api("POST", "/api/reissue/join", gm)).body.joinLink;
    expect(fresh).not.toBe(joinLink);
    expect(await shownLink(gm)).toBe(fresh);
  });

  it("is unknown for an older Campaign until someone opens the link", async () => {
    const { gm, join, joinLink } = await newCampaign();
    await env.DB.prepare("UPDATE link SET token = NULL WHERE token = ?").bind(join).run();
    expect(await shownLink(gm)).toBeNull();
    expect((await api("GET", "/api/join", join)).status).toBe(200);
    expect(await shownLink(gm)).toBe(joinLink);
  });

  it("is not given to a Join or Edit link", async () => {
    const { join } = await newCampaign();
    expect((await api("GET", "/api/join", join)).body).not.toHaveProperty("joinLink");
    const edit = tokenOf((await api("POST", "/api/join", join)).body.editLink);
    expect(JSON.stringify((await api("GET", "/api/character", edit)).body)).not.toContain(join);
  });

  it("is the only token stored in readable form", async () => {
    const { gm, join } = await newCampaign();
    await api("POST", "/api/join", join);
    const { results } = await env.DB.prepare("SELECT kind, token FROM link WHERE token IS NOT NULL").all<{ kind: string; token: string }>();
    expect(results.every((r) => r.kind === "join")).toBe(true);
    expect(results.some((r) => r.token === gm)).toBe(false);
    await expect(env.DB.prepare("UPDATE link SET token = 'x' WHERE kind = 'gm'").run()).rejects.toThrow(/CHECK/);
  });
});

describe("What a Player's link says about its Campaign", () => {
  it("names the Campaign and the character, the same on joining and on opening it", async () => {
    const { gm, join } = await newCampaign();
    await api("PUT", "/api/campaign/party-view", gm, { on: true });
    const campaign = (await api("GET", "/api/join", join)).body;
    expect(campaign).toEqual({ id: expect.any(String), name: "Neon Rain", partyView: true });
    const joined = (await api("POST", "/api/join", join)).body;
    const opened = (await api("GET", "/api/character", tokenOf(joined.editLink))).body;
    expect(opened).toEqual({ sheet: {}, rev: 1, id: joined.id, campaign });
  });
});

it("a shared link previews as the game, without saying which link it is", async () => {
  const html = await (await exports.default.fetch(`${ORIGIN}/`)).text();
  expect(html).toMatch(/<head>[\s\S]*property="og:title" content="Terminal State RPG"[\s\S]*<\/head>/);
});
