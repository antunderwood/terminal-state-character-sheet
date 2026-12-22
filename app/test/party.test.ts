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

async function joinWith(join: string, sheet: object) {
  const { editLink } = (await (await api("POST", "/api/join", join, { sheet })).json()) as { editLink: string };
  return tokenOf(editLink);
}

const vex = { _v: 1, name: "Vex", co: "Hacker", pr: "Black Hat", ht: "Human", ss: "Citizen", hp: "5", rep: "7", cred: "D8" };
const kade = { _v: 1, name: "Kade", co: "Errant", pr: "Wastelander", ht: "Ringer" };

type Party = { characters: Record<string, unknown>[] };

describe("party view setting", () => {
  it("is off by default", async () => {
    const { gm } = await newCampaign();
    expect(await (await api("GET", "/api/campaign", gm)).json()).toMatchObject({ name: "Neon Rain", partyView: false });
  });

  it("the GM link switches it on and off", async () => {
    const { gm } = await newCampaign();
    expect(await (await api("PUT", "/api/campaign/party-view", gm, { on: true })).json()).toEqual({ partyView: true });
    expect(((await (await api("GET", "/api/campaign", gm)).json()) as { partyView: boolean }).partyView).toBe(true);
    await api("PUT", "/api/campaign/party-view", gm, { on: false });
    expect(((await (await api("GET", "/api/campaign", gm)).json()) as { partyView: boolean }).partyView).toBe(false);
  });

  it("Join and Edit links cannot change it", async () => {
    const { gm, join } = await newCampaign();
    const edit = await joinWith(join, vex);
    expect((await api("PUT", "/api/campaign/party-view", join, { on: true })).status).toBe(403);
    expect((await api("PUT", "/api/campaign/party-view", edit, { on: true })).status).toBe(403);
    expect((await api("PUT", "/api/campaign/party-view", undefined, { on: true })).status).toBe(401);
    expect(((await (await api("GET", "/api/campaign", gm)).json()) as { partyView: boolean }).partyView).toBe(false);
  });

  it("needs a true or false", async () => {
    const { gm } = await newCampaign();
    expect((await api("PUT", "/api/campaign/party-view", gm, { on: "yes" })).status).toBe(400);
  });

  it("is per Campaign", async () => {
    const a = await newCampaign();
    const b = await newCampaign();
    await api("PUT", "/api/campaign/party-view", a.gm, { on: true });
    expect(((await (await api("GET", "/api/campaign", b.gm)).json()) as { partyView: boolean }).partyView).toBe(false);
  });
});

describe("party view for Players", () => {
  it("is refused with no data while it is off", async () => {
    const { join } = await newCampaign();
    const edit = await joinWith(join, vex);
    for (const token of [join, edit]) {
      const res = await api("GET", "/api/party", token);
      expect(res.status).toBe(403);
      expect(JSON.stringify(await res.json())).not.toContain("Vex");
    }
  });

  it("shows exactly name, Concept, Profession and Humanity type when on", async () => {
    const { gm, join } = await newCampaign();
    await joinWith(join, vex);
    await api("PUT", "/api/campaign/party-view", gm, { on: true });
    const res = await api("GET", "/api/party", join);
    expect(res.status).toBe(200);
    expect(((await res.json()) as Party).characters).toEqual([
      { name: "Vex", concept: "Hacker", profession: "Black Hat", humanityType: "Human", mine: false },
    ]);
  });

  it("never includes vitals, Rep, Cred, times or sheet data", async () => {
    const { gm, join } = await newCampaign();
    const edit = await joinWith(join, vex);
    await api("PUT", "/api/campaign/party-view", gm, { on: true });
    const text = await (await api("GET", "/api/party", edit)).text();
    for (const leak of ["health", "resolve", "firewall", "rep", "cred", "updatedAt", "sheet", "social", "D8"]) {
      expect(text.toLowerCase()).not.toContain(leak.toLowerCase());
    }
  });

  it("marks the caller's own character with an Edit link, nobody with a Join link", async () => {
    const { gm, join } = await newCampaign();
    const vexEdit = await joinWith(join, vex);
    await joinWith(join, kade);
    await api("PUT", "/api/campaign/party-view", gm, { on: true });
    const mine = ((await (await api("GET", "/api/party", vexEdit)).json()) as Party).characters;
    expect(mine.map((c) => [c.name, c.mine])).toEqual([["Vex", true], ["Kade", false]]);
    const anon = ((await (await api("GET", "/api/party", join)).json()) as Party).characters;
    expect(anon.every((c) => c.mine === false)).toBe(true);
  });

  it("leaves out deleted characters and rejects the Edit link of one", async () => {
    const { gm, join } = await newCampaign();
    const vexEdit = await joinWith(join, vex);
    await joinWith(join, kade);
    await api("PUT", "/api/campaign/party-view", gm, { on: true });
    const roster = ((await (await api("GET", "/api/roster", gm)).json()) as { characters: { id: string; name: string }[] }).characters;
    await api("DELETE", `/api/roster/characters/${roster.find((c) => c.name === "Vex")!.id}`, gm);
    expect(((await (await api("GET", "/api/party", join)).json()) as Party).characters.map((c) => c.name)).toEqual(["Kade"]);
    expect((await api("GET", "/api/party", vexEdit)).status).toBe(401);
  });

  it("rejects a re-issued Join link and shows only its own Campaign", async () => {
    const a = await newCampaign();
    const b = await newCampaign();
    await joinWith(a.join, vex);
    await joinWith(b.join, kade);
    await api("PUT", "/api/campaign/party-view", a.gm, { on: true });
    await api("PUT", "/api/campaign/party-view", b.gm, { on: true });
    expect(((await (await api("GET", "/api/party", b.join)).json()) as Party).characters.map((c) => c.name)).toEqual(["Kade"]);
    await api("POST", "/api/reissue/join", a.gm);
    expect((await api("GET", "/api/party", a.join)).status).toBe(401);
  });

  it("is not for the GM link, and needs a link", async () => {
    const { gm } = await newCampaign();
    expect((await api("GET", "/api/party", gm)).status).toBe(403);
    expect((await api("GET", "/api/party")).status).toBe(401);
  });
});
