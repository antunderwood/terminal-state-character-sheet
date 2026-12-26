import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { env, exports } from "cloudflare:workers";
import { DOWNTIME_EVENTS, ENCOUNTERS, RANKS, drawEncounter, type Encounter, type Place } from "../src/encounters";
import { setRandomSource } from "../src/rolls";
import { hashToken } from "../src/tokens";

// Expected results are read off the printed cards (core pp.268 to 273), the Downtime Events table (core p.257) and PROXIE Alpha v2.
const SIGNED_IN = { cookie: "__Host-ts_session=encounter-session" };
beforeAll(async () => {
  await env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken("encounter-session"), "solo@example.com", Date.now() + 3_600_000).run();
});
afterEach(() => setRandomSource(null));
function fixed(...faces: [value: number, size: number][]) {
  let i = 0;
  setRandomSource(() => (faces[i][0] - 0.5) / faces[i++][1]);
}
async function call(method: string, path: string, headers: Record<string, string>, body?: object) {
  const res = await exports.default.fetch(`https://terminal-state.test${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
}
async function adventure() {
  const token = new URL((await call("POST", "/api/solo", SIGNED_IN, { name: "Hollows" })).body.link).hash.replace("#adventure=", "");
  const api = (method: string, path = "", body?: object) => call(method, `/api/solo${path}`, { "x-link-token": token }, body);
  // A scene whose Check was a plain YES with the system armed, so a spend is due.
  const armed = async (edge = 3) => {
    await api("PUT", "/edge", { edge });
    await api("POST", "/scenes", { title: "The platform" });
    await api("POST", "/queries", { question: "Does it open as I framed it?", confidence: "even", meter: "higher", check: true, typed: [9] });
  };
  return { api, armed };
}

describe("the printed cards", () => {
  // Each card as printed: rank, name, then the icons: M moon, S sun, D downtime clock, and the changes to surveillance and survival.
  const CARDS: Record<Place, string> = {
    terminals: "2 MANDATORY CHECKPOINT MS +1 0|3 AFTERMARKET MD -1 0|4 DRUNKARDS MS 0 0|5 STREET PREACHER MSD 0 0|6 GANG WAR MS 0 +1|7 PROTEST MSD +1 0|8 GRAND THEFT AUTO MS 0 0|9 FOOD RIOT MS +1 +1|10 DRONE SWEEP MS +2 0|J MUSIC FESTIVAL MD -1 0|Q TRAFFIC JAM MSD 0 0|K MOTOCYKOS MS 0 0|A SKYCICLE FALL MS 0 +2",
    stations: "2 DYING NORA AGENT MS +1 0|3 REAPER PATROL MS +1 0|4 CORPORATE BLOCKADE MS +2 +1|5 TRAM DELAY MS 0 0|6 COLLISION ALERT MS +1 +1|7 POP-UP ART EXHIBIT MSD -1 0|8 LOST MS -1 0|9 DRONE GONE WILD MS +1 0|10 ASTRAL CULT CEREMONY MSD +1 0|J GRAVITY SWELL MS 0 +1|Q OXYGEN RATION WARNING MS +1 +1|K LOW-G BLACK MARKET MSD -2 0|A EXPLOSIVE DECOMPRESSION MS 0 +2",
    net: "2 GLITCHWAVE MS 0 +1|3 IDENTITY FORK MS -1 0|4 DATA VAULT BREACH MS +1 0|5 RESONANCE SIGNAL MSD -1 0|6 RETRO VIRUS MS 0 +1|7 PROXY WAR MSD 0 0|8 GOD MODE MS +1 -2|9 MEMORY LEAK MARKET MSD 0 0|10 DECRYPTION GARDEN MS +2 0|J ROGUE AI MS 0 0|Q BOUNTY PING MS +1 0|K THE UNDERNET MS -2 0|A DAEMON SWARM MS 0 +2",
    zones: "2 CARBEQUE MSD 0 -1|3 PHANTOM MINEFIELD MS 0 +1|4 DEAD TECH CATHEDRAL MSD 0 0|5 GOLIATH PATROL DRONE MS +1 0|6 HIGHWAY LEVIATHAN MS 0 0|7 FORGOTTEN GRELL POD MS +1 +1|8 FERAL CYBER-PACK MS 0 +1|9 SMUGGLER RENDEZVOUS M +1 0|10 GROUND ZERO MS 0 +1|J AMBUSHED CARAVAN MS 0 +1|Q MAKESHIFT MARKET MSD 0 -2|K REFUGEE CAMP MS +1 0|A RADIATION STORM MS 0 +2",
  };
  const signed = (n = 0) => (n > 0 ? `+${n}` : String(n));
  const read = (c: Encounter, i: number) => `${RANKS[i]} ${c.name} M${c.nightOnly ? "" : "S"}${c.downtime ? "D" : ""} ${signed(c.surveillance)} ${signed(c.survival)}`;
  it.each(Object.keys(CARDS) as Place[])("has every %s card with its icons", (place) => {
    expect(ENCOUNTERS[place].map(read)).toEqual(CARDS[place].split("|"));
    expect(ENCOUNTERS[place].every((c) => /[.?]$/.test(c.text) && !/FACTION|NUMBER/.test(c.text))).toBe(true);
  });

  it("has the ten Downtime Events in order", () => {
    expect(DOWNTIME_EVENTS.map((e) => e.name)).toEqual(["Bar Time", "Equipment Check", "Street Food Crawl", "Mesh Dive", "Shopping Spree", "Bathhouse Break", "Rooftop & Chill", "Repair Favor", "Capsule Sleep", "Game Night"]);
  });

  it("works out the number for the crew", () => {
    const about = (at: number, crew: number) => drawEncounter("terminals", [], crew, () => at / 13).about;
    expect(about(0, 3)).toBe("Night or day. Faction: Corpsec & Citizens. Number: Crew x 2 = 6.");
    expect(about(1, 1)).toBe("Night only. Suits downtime. Faction: Citizens. Number: Crew x 50 = 50.");
    expect(about(6, 2)).toContain("Number: 1 (Crew + 2 = 4).");
    expect(about(11, 1)).toContain("Number: Crew - 1 = 1 (minimum 1).");
  });

  it("draws every card once, the ace too, before any comes again", () => {
    const met = ["5♠"];
    for (let i = 0; i < 26; i++) met.push(drawEncounter("zones", met, 1, Math.random).card);
    expect(new Set(met.slice(1, 14)).size).toBe(13);
    expect(new Set(met.slice(14)).size).toBe(13);
    expect(met).toContain("A♥");
  });
});

describe("an Encounter the system buys (PROXIE pp.12 and 13)", () => {
  it("is a card for the place, for 1 Edge, and moves the meters", async () => {
    const { api, armed } = await adventure();
    await api("PUT", "/meters", { surveillance: 2, survival: 0 });
    await armed();
    fixed([8, 13]); // 9 of clubs
    const { status, body } = await api("POST", "/spends", { context: "sprawl", typed: [2] });
    expect(status).toBe(201);
    expect(body).toMatchObject({ edge: 2, spendDue: false, surveillance: 3, survival: 1, event: { data: { name: "ENCOUNTER", cost: 1, encounter: { card: "9♣", name: "FOOD RIOT", place: "terminals" } } } });
    expect(body.event.data.text).toMatch(/^Supply trucks overturned/);
    const { markdown } = (await api("GET", "/markdown")).body;
    expect(markdown).toContain("The system spends: ENCOUNTER, FOOD RIOT.");
    expect(markdown).toContain("Edge 3 to 2, Surveillance 2 to 3, Survival 0 to 1");
  });

  it("comes from the net while hacking, and from the deck asked for elsewhere", async () => {
    const { api, armed } = await adventure();
    await armed(9);
    fixed([13, 13], [13, 13]);
    expect((await api("POST", "/spends", { context: "system", sentience: 0, place: "zones", typed: [1] })).body.event.data.encounter.card).toBe("A♠");
    await armed(9);
    expect((await api("POST", "/spends", { context: "sprawl", place: "nowhere", typed: [1] })).status).toBe(400);
    expect((await api("POST", "/spends", { context: "sprawl", place: "zones", typed: [1] })).body.event.data.encounter.card).toBe("A♥");
  });

  it("never lowers a meter below 0, and other effects draw no card", async () => {
    const { api, armed } = await adventure();
    await armed(9);
    fixed([2, 13]); // Aftermarket, surveillance -1
    expect((await api("POST", "/spends", { context: "sprawl", typed: [3] })).body).toMatchObject({ surveillance: 0, event: { data: { encounter: { card: "3♣" } } } });
    await armed(9);
    expect((await api("POST", "/spends", { context: "sprawl", typed: [4] })).body.event.data.encounter).toBeUndefined();
  });

  it("rerolled, puts the meters back first", async () => {
    const { api, armed } = await adventure();
    await armed();
    fixed([9, 13]); // Drone sweep, surveillance +2
    const spent = (await api("POST", "/spends", { context: "sprawl", typed: [1] })).body;
    expect(spent).toMatchObject({ surveillance: 2, reroll: { says: expect.arrayContaining(["Surveillance goes from 2 back to 0."]) } });
    expect((await api("POST", "/reroll", { typed: [6] })).body).toMatchObject({ surveillance: 0, edge: 1, event: { data: { name: "INNOCENT IN DANGER" } } });
  });

  it("removed, offers to put the meters back", async () => {
    const { api, armed } = await adventure();
    await armed();
    fixed([9, 13]);
    const { event } = (await api("POST", "/spends", { context: "sprawl", typed: [1] })).body;
    expect((await api("POST", "/removing", { id: event.id })).body.back).toMatchObject({ surveillance: { from: 0, to: 2 }, edge: { from: 3, to: 2 } });
    await api("POST", "/removals", { id: event.id, putBack: true });
    expect((await api("GET")).body).toMatchObject({ surveillance: 0, edge: 3 });
  });
});

describe("a Downtime Event (PROXIE p.18)", () => {
  it("is rolled in a downtime scene until it closes, and changes no numbers", async () => {
    const { api } = await adventure();
    expect((await api("POST", "/downtimes", { typed: [6] })).status).toBe(409);
    await api("POST", "/scenes", { title: "The dock" });
    expect((await api("POST", "/downtimes", { typed: [6] })).status).toBe(409);
    await api("POST", "/scenes", { title: "Harney", downtime: true });
    expect((await api("POST", "/downtimes", { typed: [11] })).status).toBe(400);
    const { status, body } = await api("POST", "/downtimes", { typed: [6] });
    expect(status).toBe(201);
    expect(body).toMatchObject({ surveillance: 0, survival: 0, edge: 0, reroll: { sizes: [10] }, event: { kind: "downtime", data: { name: "Bathhouse Break", roll: 6 } } });
    expect((await api("POST", "/reroll", { typed: [10] })).body.event.data.name).toBe("Game Night");
    expect((await api("GET", "/markdown")).body.markdown).toContain("**Game Night.**");
    await api("POST", "/closes", {});
    expect((await api("POST", "/downtimes", { typed: [6] })).status).toBe(409);
  });
});
