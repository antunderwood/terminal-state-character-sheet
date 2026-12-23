import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { env, exports } from "cloudflare:workers";
import { isJournalDoc, noteMarkdown, type DocNode } from "../src/journal";
import { setRandomSource } from "../src/rolls";
import { hashToken } from "../src/tokens";

const SIGNED_IN = { cookie: "__Host-ts_session=journal-session" };
beforeAll(async () => {
  await env.DB.prepare("INSERT INTO session (token_hash, email, expires_at) VALUES (?, ?, ?)").bind(await hashToken("journal-session"), "solo@example.com", Date.now() + 3_600_000).run();
});
afterEach(() => setRandomSource(null));

async function call(method: string, path: string, headers: Record<string, string>, body?: object) {
  const res = await exports.default.fetch(`https://terminal-state.test${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
}
async function adventure() {
  const made = await call("POST", "/api/solo", SIGNED_IN, { name: "Cold *Storage*" });
  const token = new URL(made.body.link).hash.replace("#adventure=", "");
  return (method: string, path = "", body?: object) => call(method, `/api/solo${path}`, { "x-link-token": token }, body);
}

const text = (t: string, ...marks: string[]): DocNode => ({ type: "text", text: t, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const p = (...content: DocNode[]): DocNode => ({ type: "paragraph", content });
const li = (...content: DocNode[]): DocNode => ({ type: "listItem", content });
const doc = (...content: DocNode[]): DocNode => ({ type: "doc", content });
const CHECK = { question: "Does it start as I expect?", confidence: "likely", meter: "surveillance", typed: [8], check: true };

describe("a note as Markdown", () => {
  it.each([
    ["marks, with the spaces outside them", doc(p(text("We "), text("want it ", "bold"), text("now", "bold", "italic"))), "We **want it** ***now***"],
    ["a heading", doc({ type: "heading", attrs: { level: 3 }, content: [text("The dock")] }, p(text("Dark."))), "### The dock\n\nDark."],
    ["a bulleted list with a list inside", doc({ type: "bulletList", content: [li(p(text("Alarm")), { type: "orderedList", attrs: { start: 1 }, content: [li(p(text("Cut it")))] }), li(p(text("Lights")))] }), "- Alarm\n  1. Cut it\n- Lights"],
    ["a numbered list that starts at 3", doc({ type: "orderedList", attrs: { start: 3 }, content: [li(p(text("Three"))), li(p(text("Four")))] }), "3. Three\n4. Four"],
    ["a quote of two paragraphs", doc({ type: "blockquote", content: [p(text("Run.")), p(text("Now."))] }), "> Run.\n>\n> Now."],
    ["a line break", doc(p(text("One"), { type: "hardBreak" }, text("Two"))), "One\\\nTwo"],
    ["typed characters that look like Markdown", doc(p(text("# not *a* heading")), p(text("1. not a list")), p(text("<b>"))), "\\# not \\*a\\* heading\n\n1\\. not a list\n\n\\<b\\>"],
    ["nothing, for an empty note", doc({ type: "paragraph" }), ""],
  ])("writes %s", (_name, note, expected) => {
    expect(isJournalDoc(note)).toBe(true);
    expect(noteMarkdown(note)).toBe(expected);
  });

  it.each([
    ["an unknown node", doc({ type: "image", attrs: { src: "x" } })],
    ["an unknown mark", doc(p(text("x", "link")))],
    ["text outside a paragraph", doc(text("x"))],
    ["no document", p(text("x"))],
  ])("refuses %s", (_name, note) => expect(isJournalDoc(note)).toBe(false));
});

describe("notes in the journal", () => {
  it("are kept where they were written, and a second tab cannot overwrite them", async () => {
    const api = await adventure();
    const first = doc(p(text("First")));
    expect((await api("PUT", "/notes", { afterSeq: 0, content: first, rev: 0 })).body).toEqual({ afterSeq: 0, rev: 1 });
    expect((await api("PUT", "/notes", { afterSeq: 0, content: doc(p(text("Second"))), rev: 1 })).body.rev).toBe(2);
    for (const rev of [0, 1]) {
      const late = await api("PUT", "/notes", { afterSeq: 0, content: first, rev });
      expect(late.status).toBe(409);
      expect(late.body.current).toEqual({ content: doc(p(text("Second"))), rev: 2 });
    }
    expect((await api("GET")).body.notes).toEqual([{ afterSeq: 0, content: doc(p(text("Second"))), rev: 2 }]);
  });

  it("must follow an event that exists, hold only what the editor makes, and may be longer than other requests", async () => {
    const api = await adventure();
    const content = doc(p(text("x")));
    expect((await api("PUT", "/notes", { afterSeq: 1, content, rev: 0 })).status).toBe(400);
    expect((await api("PUT", "/notes", { afterSeq: 0, content: { type: "doc", content: [{ type: "script" }] }, rev: 0 })).status).toBe(400);
    expect((await api("PUT", "/notes", { afterSeq: 0, content: doc(p(text("x".repeat(50_000)))), rev: 0 })).status).toBe(200);
    expect((await api("PUT", "/notes", { afterSeq: 0, content: doc(p(text("x".repeat(100_000)))), rev: 1 })).status).toBeGreaterThanOrEqual(400);
  });

  it("belong to one adventure", async () => {
    const [one, two] = [await adventure(), await adventure()];
    await one("PUT", "/notes", { afterSeq: 0, content: doc(p(text("Mine"))), rev: 0 });
    const item = (await one("POST", "/items", { list: "cast", text: "Ilse" })).body.item;
    expect((await two("GET")).body).toMatchObject({ notes: [], items: [] });
    expect((await two("PATCH", `/items/${item.id}`, { text: "Gone" })).status).toBe(404);
    expect((await two("DELETE", `/items/${item.id}`)).status).toBe(404);
  });
});

describe("scenes", () => {
  it("have one Check each, which may repeat the same question (PROXIE p.17)", async () => {
    const api = await adventure();
    expect((await api("POST", "/queries", CHECK)).status).toBe(409); // no scene yet
    for (const title of ["The dock", "The van"]) {
      expect((await api("POST", "/scenes", { title })).body.event).toMatchObject({ kind: "scene", data: { title } });
      expect((await api("POST", "/queries", CHECK)).body.event.data.check).toBe(true);
      expect((await api("POST", "/queries", CHECK)).status).toBe(409);
    }
    expect((await api("POST", "/scenes", { title: " " })).status).toBe(400);
  });

  it("wait until an open NO is accepted or pushed", async () => {
    const api = await adventure();
    await api("POST", "/queries", { question: "Is it clear?", confidence: "even", meter: "surveillance", typed: [2] });
    expect((await api("POST", "/scenes", { title: "Next" })).status).toBe(409);
  });
});

// Levels printed on the sector spreads, core rulebook p.172 to 215.
it.each([
  [0, 2, 0], [1, 1, 0], [2, 0, 0], [3, 0, 0], [4, 1, 0], [5, 3, 0], [6, 1, 2], [7, 2, 0], [8, 2, 0], [9, 2, 0], [10, 1, 0], [11, 1, 1], [12, 0, 0], [13, 0, 0], [14, 1, 1], [15, 0, 2], [16, 2, 3],
])("sector %i sets surveillance %i and survival %i", async (sector, surveillance, survival) => {
  const api = await adventure();
  const set = await api("PUT", "/meters", { sector });
  expect(set.body).toMatchObject({ surveillance, survival, event: { kind: "meters", data: { sector: { number: sector } } } });
  expect((await api("GET")).body).toMatchObject({ surveillance, survival });
  expect((await api("PUT", "/meters", { sector: 17 })).status).toBe(400);
});

it("Threads and Cast can be added, changed, ticked off and removed", async () => {
  const api = await adventure();
  const { item } = (await api("POST", "/items", { list: "thread", text: " Who sent the van? " })).body;
  expect(item).toMatchObject({ list: "thread", text: "Who sent the van?", done: false });
  expect((await api("PATCH", `/items/${item.id}`, { done: true })).body.item).toMatchObject({ text: "Who sent the van?", done: true });
  expect((await api("PATCH", `/items/${item.id}`, { text: "Who?" })).body.item).toMatchObject({ text: "Who?", done: true });
  expect((await api("POST", "/items", { list: "other", text: "x" })).status).toBe(400);
  await api("DELETE", `/items/${item.id}`);
  expect((await api("GET")).body.items).toEqual([]);
});

it("a Cast entry has a name, an attitude and a location, and only the name is needed", async () => {
  const api = await adventure();
  const { item } = (await api("POST", "/items", { list: "cast", text: "Massoud", attitude: " Friendly but keeps score ", location: "Little Jordania" })).body;
  expect(item).toMatchObject({ text: "Massoud", attitude: "Friendly but keeps score", location: "Little Jordania" });
  expect((await api("PATCH", `/items/${item.id}`, { attitude: "Hostile" })).body.item).toMatchObject({ text: "Massoud", attitude: "Hostile", location: "Little Jordania" });
  expect((await api("PATCH", `/items/${item.id}`, { location: "" })).body.item).toMatchObject({ attitude: "Hostile", location: "" });
  expect((await api("GET")).body.items).toMatchObject([{ text: "Massoud", attitude: "Hostile", location: "" }]);
  expect((await api("POST", "/items", { list: "cast", text: "Ilse" })).body.item).toMatchObject({ text: "Ilse", attitude: "", location: "" });
  expect((await api("POST", "/items", { list: "cast", text: "", attitude: "Hostile" })).status).toBe(400);
  expect((await api("POST", "/items", { list: "cast", text: "Ilse", attitude: "x".repeat(301) })).status).toBe(400);
  expect((await api("PATCH", `/items/${item.id}`, { location: 3 })).status).toBe(400);
  const thread = (await api("POST", "/items", { list: "thread", text: "Who?", attitude: "Hostile" })).body.item;
  expect((await api("PATCH", `/items/${thread.id}`, { location: "Dock" })).body.item).toMatchObject({ text: "Who?", attitude: "", location: "" });
});

it("a Cast entry written before attitude and location keeps its whole line", async () => {
  const api = await adventure();
  const { item } = (await api("POST", "/items", { list: "thread", text: "x" })).body;
  await env.DB.prepare("INSERT INTO solo_item (id, campaign_id, list, text, created_at) SELECT 'old-' || id, campaign_id, 'cast', 'Ilse, wary', 1 FROM solo_item WHERE id = ?").bind(item.id).run();
  expect((await api("GET")).body.items[0]).toMatchObject({ list: "cast", text: "Ilse, wary", attitude: "", location: "" });
  expect((await api("GET", "/markdown")).body.markdown).toContain("- Ilse, wary\n");
});

it("the whole story downloads as Markdown, in order", async () => {
  const api = await adventure();
  await api("PUT", "/meters", { sector: 15 });
  await api("PUT", "/notes", { afterSeq: 1, content: doc(p(text("Vesper has the badge."))), rev: 0 });
  await api("POST", "/scenes", { title: "The dock" });
  await api("POST", "/queries", CHECK);
  await api("PUT", "/notes", { afterSeq: 3, content: doc({ type: "orderedList", content: [li(p(text("Alarm"))), li(p(text("Lights")))] }), rev: 0 });
  const asked = await api("POST", "/queries", { question: "Can we get in unseen?", confidence: "even", meter: "surveillance", typed: [2] });
  await api("POST", `/queries/${asked.body.event.id}/push`, { typed: [7] });
  await api("POST", "/items", { list: "thread", text: "What is in the case?" });
  await api("POST", "/items", { list: "cast", text: "Ilse, night nurse" });
  await api("POST", "/items", { list: "cast", text: "Massoud", attitude: "Friendly but keeps score", location: "Little Jordania" });
  expect((await api("GET", "/markdown")).body.markdown).toBe(`# Cold \\*Storage\\*

> **Sector 15, The Hollows.** Surveillance 0, Survival 2.

Vesper has the badge.

## Scene 1: The dock

> **YES.** Does it start as I expect? (Check, Likely, D12 = 8)

1. Alarm
2. Lights

> **NO.** Can we get in unseen? (Even odds, D10 = 2)
>
> **Pushed: YES.** (D8 = 7)

---

Surveillance 0, Survival 2, System Edge 0

## Threads

- [ ] What is in the case?

## Cast

- Ilse, night nurse
- Massoud / Attitude: Friendly but keeps score / Location: Little Jordania
`);
});
