// Notes in the solo journal: which editor documents are accepted, and the whole story as Markdown.
export type DocNode = { type: string; attrs?: Record<string, unknown>; content?: DocNode[]; marks?: { type: string }[]; text?: string };
export type StoryEvent = { id: string; seq: number; kind: string; data: any };
export type Item = { list: "thread" | "cast"; text: string; done: boolean };

const MAX_DEPTH = 20;
const BLOCKS = ["paragraph", "heading", "bulletList", "orderedList", "blockquote"];
// Every node the editor can make, and what it may hold. All of it can be written as Markdown.
const HOLDS: Record<string, string[]> = {
  doc: BLOCKS,
  paragraph: ["text", "hardBreak"],
  heading: ["text", "hardBreak"],
  bulletList: ["listItem"],
  orderedList: ["listItem"],
  listItem: BLOCKS,
  blockquote: BLOCKS,
};
const MARKS = ["bold", "italic"];
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function validNode(node: unknown, depth: number): boolean {
  if (!isObject(node) || depth > MAX_DEPTH) return false;
  const { type, attrs, content, marks, text } = node;
  if (type === "text") {
    return typeof text === "string" && text !== "" && content === undefined && (marks === undefined || (Array.isArray(marks) && marks.every((m) => isObject(m) && MARKS.includes(m.type as string))));
  }
  if (type === "hardBreak") return content === undefined;
  const holds = HOLDS[type as string];
  if (!holds || (attrs !== undefined && !isObject(attrs))) return false;
  if (type === "orderedList" && attrs?.start !== undefined && !Number.isInteger(attrs.start)) return false;
  return content === undefined || (Array.isArray(content) && content.every((c) => isObject(c) && holds.includes(c.type as string) && validNode(c, depth + 1)));
}
export const isJournalDoc = (value: unknown): value is DocNode => isObject(value) && value.type === "doc" && validNode(value, 0);

// ---- Markdown ----
// Characters that would start formatting are escaped, so the file shows what was typed.
const escapeText = (text: string) => text.replace(/[\\`*_[\]<>~|]/g, "\\$&").replace(/&(?=#?\w+;)/g, "\\&");
const escapeStart = (line: string) => line.replace(/^(\s*)([#+=-])/, "$1\\$2").replace(/^(\s*\d+)([.)])(?=\s|$)/, "$1\\$2");
export const plainMarkdown = (text: string) => text.split("\n").map((l) => escapeStart(escapeText(l))).join("\n");

function inline(nodes: DocNode[] = []): string {
  const text = nodes
    .map((n) => {
      if (n.type === "hardBreak") return "\\\n";
      const [, before, middle, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(n.text ?? "")!;
      // Markdown needs the marks against the words, so spaces go outside them.
      const mark = middle ? (n.marks ?? []).map((m) => (m.type === "bold" ? "**" : "*")).join("") : "";
      return before + mark + escapeText(middle) + [...mark].reverse().join("") + after;
    })
    .join("");
  return text.split("\n").map(escapeStart).join("\n");
}
const indent = (text: string, first: string, rest: string) => text.split("\n").map((l, i) => (i === 0 ? first + l : l && rest + l)).join("\n");

function block(node: DocNode): string {
  const inside = () => (node.content ?? []).map(block).filter(Boolean).join("\n\n");
  if (node.type === "paragraph") return inline(node.content);
  if (node.type === "heading") return "### " + inline(node.content).replace(/\\?\n/g, " ");
  if (node.type === "blockquote") return inside().split("\n").map((l) => (l ? "> " + l : ">")).join("\n");
  if (node.type === "listItem") {
    return (node.content ?? []).map((c, i) => (i > 0 && !/List$/.test(c.type) ? "\n" : "") + block(c)).join("\n");
  }
  const start = (node.attrs?.start as number | undefined) ?? 1;
  return (node.content ?? [])
    .map((item, i) => {
      const bullet = node.type === "orderedList" ? `${start + i}. ` : "- ";
      return indent(block(item), bullet, " ".repeat(bullet.length));
    })
    .join("\n");
}
export const noteMarkdown = (doc: DocNode) => (doc.content ?? []).map(block).filter((b) => b.trim()).join("\n\n");

const ANSWERS: Record<string, string> = { "yes-and": "YES, AND", yes: "YES", no: "NO", "no-but": "NO, BUT", "no-and": "NO, AND" };
const METER: Record<string, string> = { surveillance: "Surveillance", survival: "Survival" };
const diceText = (dice: { size: number; value: number }[]) => dice.map((d) => `D${d.size} = ${d.value}`).join(", ");
const sentence = (name: string) => (name === "even" ? "Even odds" : (name[0].toUpperCase() + name.slice(1)).replace(/-/g, " "));
const twistText = (twist: any) => `**Twist, ${plainMarkdown(twist.name)}.** ${plainMarkdown(twist.text)}`;
const quote = (lines: (string | false | null | undefined)[]) => lines.filter(Boolean).join("\n\n").split("\n").map((l) => (l ? "> " + l : ">")).join("\n");

function eventMarkdown(event: StoryEvent, events: StoryEvent[]): string {
  const d = event.data;
  if (event.kind === "scene") return `## Scene ${events.filter((e) => e.kind === "scene" && e.seq <= event.seq).length}: ${plainMarkdown(d.title)}`;
  if (event.kind === "meters") {
    const moves = ["surveillance", "survival"].filter((m) => d.from[m] !== d.to[m]).map((m) => `${METER[m]} ${d.from[m]} to ${d.to[m]}`);
    return quote([d.sector ? `**Sector ${d.sector.number}, ${plainMarkdown(d.sector.name)}.** Surveillance ${d.to.surveillance}, Survival ${d.to.survival}.` : moves.length ? moves.join(", ") + "." : null]);
  }
  if (event.kind === "keywords") return quote([`**${d.action.word} / ${d.subject.word}.** ${plainMarkdown(d.question)}`]);
  if (event.kind !== "query") return ""; // a push or accepted NO is told with its question
  const after = events.find((e) => (e.kind === "push" || e.kind === "accept") && e.data.queryId === event.id);
  return quote([
    `**${ANSWERS[d.answer]}.** ${plainMarkdown(d.question)} (${d.check ? "Check, " : ""}${sentence(d.confidence)}, ${diceText(d.dice)})`,
    d.twist && twistText(d.twist),
    after?.kind === "push" && `**Pushed: ${ANSWERS[after.data.answer]}.** (${diceText(after.data.dice)}${after.data.raised ? `, ${METER[after.data.meter]} +1` : ""})`,
    after?.data.twist && twistText(after.data.twist),
  ]);
}

export function storyMarkdown(story: { name: string; surveillance: number; survival: number; events: StoryEvent[]; notes: { afterSeq: number; content: DocNode }[]; items: Item[] }): string {
  const notes = new Map(story.notes.map((n) => [n.afterSeq, noteMarkdown(n.content)]));
  const list = (title: string, items: string[]) => (items.length ? [`## ${title}`, items.join("\n")] : []);
  return (
    [
      `# ${plainMarkdown(story.name)}`,
      notes.get(0),
      ...story.events.flatMap((e) => [eventMarkdown(e, story.events), notes.get(e.seq)]),
      "---",
      `Surveillance ${story.surveillance}, Survival ${story.survival}`,
      ...list("Threads", story.items.filter((i) => i.list === "thread").map((i) => `- [${i.done ? "x" : " "}] ${plainMarkdown(i.text)}`)),
      ...list("Cast", story.items.filter((i) => i.list === "cast").map((i) => `- ${plainMarkdown(i.text)}`)),
    ]
      .filter(Boolean)
      .join("\n\n") + "\n"
  );
}
