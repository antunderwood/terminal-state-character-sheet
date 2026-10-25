import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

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

async function addCharacter(gm: string) {
  const body = (await (await api("POST", "/api/roster/characters", gm)).json()) as { id: string; editLink: string };
  return { id: body.id, edit: tokenOf(body.editLink) };
}

describe("Re-issue the GM link", () => {
  it("returns a new GM link once; the old one stops working and the new one works", async () => {
    const { gm } = await newCampaign();
    const res = await api("POST", "/api/reissue/gm", gm);
    expect(res.status).toBe(200);
    const { gmLink } = (await res.json()) as { gmLink: string };
    expect(gmLink).toMatch(new RegExp(`^${ORIGIN}/#gm=[A-Za-z0-9_-]{22}$`));
    const fresh = tokenOf(gmLink);
    expect(fresh).not.toBe(gm);
    expect((await api("GET", "/api/campaign", gm)).status).toBe(401);
    expect((await api("POST", "/api/reissue/gm", gm)).status).toBe(401);
    expect((await api("GET", "/api/campaign", fresh)).status).toBe(200);
    expect((await api("POST", "/api/reissue/gm", fresh)).status).toBe(200);
  });

  it("leaves the Join link and characters working", async () => {
    const { gm, join } = await newCampaign();
    const c = await addCharacter(gm);
    const { gmLink } = (await (await api("POST", "/api/reissue/gm", gm)).json()) as { gmLink: string };
    expect((await api("GET", "/api/join", join)).status).toBe(200);
    expect((await api("GET", "/api/character", c.edit)).status).toBe(200);
    expect((await api("GET", "/api/roster", tokenOf(gmLink))).status).toBe(200);
  });

  it("is refused without a GM token", async () => {
    const { join, gm } = await newCampaign();
    const c = await addCharacter(gm);
    expect((await api("POST", "/api/reissue/gm")).status).toBe(401);
    expect((await api("POST", "/api/reissue/gm", "nope")).status).toBe(401);
    expect((await api("POST", "/api/reissue/gm", join)).status).toBe(403);
    expect((await api("POST", "/api/reissue/gm", c.edit)).status).toBe(403);
    expect((await api("GET", "/api/campaign", gm)).status).toBe(200);
  });
});

describe("Re-issue the Join link", () => {
  it("returns a new Join link once; the old one stops working and the new one works", async () => {
    const { gm, join } = await newCampaign();
    const res = await api("POST", "/api/reissue/join", gm);
    expect(res.status).toBe(200);
    const { joinLink } = (await res.json()) as { joinLink: string };
    expect(joinLink).toMatch(new RegExp(`^${ORIGIN}/#join=[A-Za-z0-9_-]{22}$`));
    const fresh = tokenOf(joinLink);
    expect(fresh).not.toBe(join);
    expect((await api("GET", "/api/join", join)).status).toBe(401);
    expect((await api("POST", "/api/join", join)).status).toBe(401);
    expect((await api("POST", "/api/join", fresh)).status).toBe(201);
  });

  it("leaves the GM link and existing characters working", async () => {
    const { gm } = await newCampaign();
    const c = await addCharacter(gm);
    await api("POST", "/api/reissue/join", gm);
    expect((await api("GET", "/api/campaign", gm)).status).toBe(200);
    expect((await api("GET", "/api/character", c.edit)).status).toBe(200);
  });

  it("needs a GM token", async () => {
    const { gm, join } = await newCampaign();
    expect((await api("POST", "/api/reissue/join")).status).toBe(401);
    expect((await api("POST", "/api/reissue/join", join)).status).toBe(403);
    expect((await api("POST", "/api/reissue/join", (await addCharacter(gm)).edit)).status).toBe(403);
    expect((await api("GET", "/api/join", join)).status).toBe(200);
  });
});

describe("Re-issue a character's Edit link", () => {
  it("returns a new Edit link once; the old one stops working and the new one opens the same character", async () => {
    const { gm } = await newCampaign();
    const c = await addCharacter(gm);
    await api("PUT", "/api/character", c.edit, { sheet: { name: "Vex" }, overwrite: true });
    const res = await api("POST", `/api/roster/characters/${c.id}/reissue`, gm);
    expect(res.status).toBe(200);
    const { editLink } = (await res.json()) as { editLink: string };
    expect(editLink).toMatch(new RegExp(`^${ORIGIN}/#edit=[A-Za-z0-9_-]{22}$`));
    const fresh = tokenOf(editLink);
    expect((await api("GET", "/api/character", c.edit)).status).toBe(401);
    expect((await api("PUT", "/api/character", c.edit, { sheet: {}, overwrite: true })).status).toBe(401);
    const loaded = (await (await api("GET", "/api/character", fresh)).json()) as { sheet: { name: string } };
    expect(loaded.sheet.name).toBe("Vex");
  });

  it("does not affect other characters or the other links", async () => {
    const { gm, join } = await newCampaign();
    const a = await addCharacter(gm);
    const b = await addCharacter(gm);
    await api("POST", `/api/roster/characters/${a.id}/reissue`, gm);
    expect((await api("GET", "/api/character", b.edit)).status).toBe(200);
    expect((await api("GET", "/api/campaign", gm)).status).toBe(200);
    expect((await api("GET", "/api/join", join)).status).toBe(200);
  });

  it("is refused for another Campaign's GM, an unknown id, and non-GM tokens", async () => {
    const one = await newCampaign();
    const two = await newCampaign();
    const c = await addCharacter(one.gm);
    expect((await api("POST", `/api/roster/characters/${c.id}/reissue`, two.gm)).status).toBe(404);
    expect((await api("POST", `/api/roster/characters/nope/reissue`, one.gm)).status).toBe(404);
    expect((await api("POST", `/api/roster/characters/${c.id}/reissue`)).status).toBe(401);
    expect((await api("POST", `/api/roster/characters/${c.id}/reissue`, c.edit)).status).toBe(403);
    expect((await api("POST", `/api/roster/characters/${c.id}/reissue`, one.join)).status).toBe(403);
    expect((await api("GET", "/api/character", c.edit)).status).toBe(200);
  });
});

describe("A GM token from another Campaign", () => {
  it("re-issues only its own Campaign's links", async () => {
    const one = await newCampaign();
    const two = await newCampaign();
    await api("POST", "/api/reissue/gm", two.gm);
    await api("POST", "/api/reissue/join", two.gm);
    expect((await api("GET", "/api/campaign", one.gm)).status).toBe(200);
    expect((await api("GET", "/api/join", one.join)).status).toBe(200);
  });
});
