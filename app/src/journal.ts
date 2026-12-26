// The solo journal: which editor documents are accepted as notes, how a sheet roll is told, and the whole story as Markdown.
import type { Aid } from "./scenario";
import { CONDITIONS, type DieResult, type RollRequest, type RollResult } from "./roll";

export type DocNode = { type: string; attrs?: Record<string, unknown>; content?: DocNode[]; marks?: { type: string }[]; text?: string };
export type StoryEvent = { id: string; seq: number; kind: string; data: any };
export type Item = { list: "thread" | "cast"; text: string; attitude: string; location: string; done: boolean }; // a Cast entry's text is the name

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

// ---- Rolls made on a crew sheet ----
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const steps = (n: number) => count(n, "Step", "Steps");
const outcome = (r: { success: boolean; successes: number }) => (r.success ? count(r.successes, "success", "successes") : "Failed");
const faces = (dice: DieResult[]) => dice.map((d) => `D${d.size} = ${d.value}${d.kind === "base" ? "" : ` (${d.kind})`}`).join(", ");

function checkOutcome(request: RollRequest, r: RollResult): string {
  const drop = r.drop ?? 0;
  if (request.check === "armor") return (r.successes ? `Stops ${r.successes} damage` : "Stops no damage") + (drop ? `, armor drops ${steps(drop)} if any gets through` : "");
  if (request.check === "firewall") return `Cancels ${r.successes || "none"} of the hack` + (drop ? `, ${drop} Breach if it gets through` : "");
  const name = request.check === "ammo" ? "Ammo die" : "Cred";
  return drop ? `${name} drops ${steps(drop)}` : `${name} holds`;
}

// The outcome in words, and what came with it. Kept with the event, so the page and the Markdown say the same.
export function rollStory(request: RollRequest, r: RollResult): { face: number; outcome: string; dice: string; also: string[]; pushed?: { outcome: string; dice: string; also: string[] } } {
  const face = Math.max(...(r.push?.after ?? r.dice).map((d) => d.value));
  if (request.check) return { face, outcome: checkOutcome(request, r), dice: faces(r.dice), also: [] };
  const condition = request.attribute && CONDITIONS[request.attribute];
  const also = [
    request.pressure && `${METER[request.pressure.meter]} ${request.pressure.level}: ${steps(request.pressure.steps)} down`,
    r.mishap && (condition ? `Mishap: ${condition}${request.gear ? ", or the item drops 1 Step" : ""}` : "Mishap"),
    request.styleSpent && `${request.styleSpent} Style spent, the system gains ${request.styleSpent} Edge`,
    r.style > 0 && `Gain ${r.style} Style`,
    r.ammo && (r.ammo.empty ? "The weapon is empty" : "Ammo holds"),
  ].filter((line): line is string => !!line);
  const told = { face, outcome: outcome(r), dice: faces(r.dice), also };
  const p = r.push;
  if (!p) return told;
  const first = r.firstPush;
  const after = [
    first && `Pushed twice, first ${outcome(first)}: ${faces(first.after)}${first.condition && condition ? `, ${condition}` : ""}${first.styleGained ? `, gain ${first.styleGained} Style` : ""}`,
    p.condition && condition,
    p.styleGained > 0 && `Gain ${p.styleGained} Style`,
    p.fumble && "Fumble",
    p.jam && "Jam",
    p.glitch && "Glitch",
    p.reliability?.drops && "Reliability drops 1 Step",
  ].filter((line): line is string => !!line);
  return { ...told, pushed: { outcome: outcome(p), dice: faces(p.after), also: after } };
}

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

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

function eventMarkdown(event: StoryEvent, events: StoryEvent[]): string {
  const d = event.data;
  if (event.kind === "scene") return `## Scene ${events.filter((e) => e.kind === "scene" && e.seq <= event.seq).length}: ${plainMarkdown(d.title)}${d.downtime ? " (downtime)" : ""}`;
  if (event.kind === "meters") {
    const moves = ["surveillance", "survival"].filter((m) => d.from[m] !== d.to[m]).map((m) => `${METER[m]} ${d.from[m]} to ${d.to[m]}`);
    return quote([d.sector ? `**Sector ${d.sector.number}, ${plainMarkdown(d.sector.name)}.** Surveillance ${d.to.surveillance}, Survival ${d.to.survival}.` : moves.length ? moves.join(", ") + "." : null]);
  }
  if (event.kind === "keywords") return quote([`**${d.action.word} / ${d.subject.word}.** ${plainMarkdown(d.question)}`]);
  if (event.kind === "edge") return quote([`System Edge ${d.from} to ${d.to}.`]);
  if (event.kind === "style") return quote([`${plainMarkdown(d.by.name)} spends 1 Style. System Edge ${d.edge}.`]);
  if (event.kind === "spend") {
    const moves = d.meters ? ["surveillance", "survival"].filter((m) => d.meters.from[m] !== d.meters.to[m]).map((m) => `, ${METER[m]} ${d.meters.from[m]} to ${d.meters.to[m]}`).join("") : "";
    return quote([`**The system spends: ${d.name}${d.encounter ? `, ${plainMarkdown(d.encounter.name)}` : ""}.** ${plainMarkdown(d.text)} (D10 = ${d.roll}, Edge ${d.from} to ${d.to}${moves})`, d.encounter && plainMarkdown(`${d.encounter.card}. ${d.encounter.about}`)]);
  }
  if (event.kind === "downtime") return quote([`**${plainMarkdown(d.name)}.** ${plainMarkdown(d.text)} (Downtime event, D10 = ${d.roll})`]);
  if (event.kind === "job") {
    const lines = [["Client", d.client.text], ["Ask", d.own ? d.ask.text || d.ask.name : `${d.ask.name}: ${d.ask.text}`], ["Target", d.target?.word], ["Location", d.location && `${d.location.name}, ${d.location.district}`], ["Payout", d.payout.text]];
    return quote([d.own ? "**A job of your own.**" : "**A job offer.**", lines.filter(([, text]) => text).map(([name, text]) => `- ${name}: ${plainMarkdown(text.replace(/\s*\n\s*/g, " "))}`).join("\n")]); // one line each, or the list would break
  }
  if (event.kind === "doctrine") return quote([`**${plainMarkdown(d.name)}.**`, [["Prefers", d.prefers], ["Breaks", d.breaks], ["Never", d.never]].map(([name, text]) => `- ${name}: ${plainMarkdown(text)}`).join("\n")]);
  if (event.kind === "close") {
    const moves = ["surveillance", "survival"].filter((m) => d.from[m] !== d.to[m]).map((m) => `${METER[m]} ${d.from[m]} to ${d.to[m]}`).concat(d.emptied ? [`System Edge ${d.emptied} to 0`] : []);
    return quote([`**The scene closes.** ${moves.length ? moves.join(", ") + "." : "The meters stay as they are."}`, d.triggers.map((t: any) => `- ${plainMarkdown(t.text)}: ${METER[t.meter]} ${signed(t.change)}`).join("\n")]);
  }
  if (event.kind === "debrief") return quote([`**Debrief.** ${d.members.map((m: any) => `${plainMarkdown(m.name)}: AP ${signed(m.ap)}, Rep ${signed(m.rep)}`).join(". ")}.${d.members.some((m: any) => m.onSheet) ? ` Now on the ${d.members.length > 1 ? "sheets" : "sheet"}.` : ""}`]);
  if (event.kind === "secret") return quote([`**A secret surfaces.** ${plainMarkdown(d.text)}`]);
  if (event.kind === "track") return quote([`**${plainMarkdown(d.name)}, ${d.from} to ${d.to}.**${d.note ? " " + plainMarkdown(d.note) : ""}`]);
  if (event.kind === "table") return quote([`**${plainMarkdown(d.name)}: ${d.total}.** (${diceText(d.dice)})`]);
  if (event.kind === "take") return quote([`**The job is taken.**${d.meters ? ` Meters set for ${plainMarkdown(events.find((e) => e.id === d.jobId)?.data.location?.name ?? "the job")}${d.meters.surveillance || d.meters.survival ? ":" : ". This sector starts at"} Surveillance ${d.meters.surveillance}, Survival ${d.meters.survival}.` : ""}`]); // never the Lie: it is told when it surfaces
  if (event.kind === "surface") return quote([`**The lie surfaces.** ${plainMarkdown(d.lie.text)}`]);
  if (event.kind === "decline" || event.kind === "finish") return quote([`Job ${event.kind === "finish" ? "finished" : "turned down"}: ${plainMarkdown([d.ask, d.place].filter(Boolean).join(", "))}.`]);
  if (event.kind === "roll") {
    const line = (r: { outcome: string; dice: string; also: string[] }, first: string) => `**${first}${r.outcome}.** (${[r.dice, ...r.also].join(". ")})`;
    return quote([line(d, `${plainMarkdown(d.by.name)}, ${plainMarkdown(d.label)}: `), d.pushed && line(d.pushed, "Pushed: ")]);
  }
  if (event.kind !== "query") return ""; // a push or accepted NO is told with its question
  const after = events.find((e) => (e.kind === "push" || e.kind === "accept") && e.data.queryId === event.id);
  return quote([
    `**${ANSWERS[d.answer]}.** ${plainMarkdown(d.question)} (${d.by ? plainMarkdown(d.by.name) + ", " : ""}${d.check ? "Check, " : ""}${sentence(d.confidence)}, ${diceText(d.dice)}${d.styled ? ", 1 Style spent" : ""})`,
    d.twist && twistText(d.twist),
    after?.kind === "push" && `**Pushed: ${ANSWERS[after.data.answer]}.** (${diceText(after.data.dice)}${after.data.raised ? `, ${METER[after.data.meter]} +1` : ""})`,
    after?.data.twist && twistText(after.data.twist),
  ]);
}

export function storyMarkdown(story: { name: string; surveillance: number; survival: number; edge: number; crew: { name: string | null; concept: string | null; profession: string | null }[]; events: StoryEvent[]; notes: { afterSeq: number; content: DocNode }[]; items: Item[]; aids: Aid[] }): string {
  const notes = new Map(story.notes.map((n) => [n.afterSeq, noteMarkdown(n.content)]));
  const list = (title: string, items: string[]) => (items.length ? [`## ${title}`, items.join("\n")] : []);
  return (
    [
      `# ${plainMarkdown(story.name)}`,
      notes.get(0),
      ...story.events.flatMap((e) => [eventMarkdown(e, story.events), notes.get(e.seq)]),
      "---",
      `Surveillance ${story.surveillance}, Survival ${story.survival}, System Edge ${story.edge}`,
      // Never a held secret: it is told when it surfaces.
      ...list("Tracks", story.aids.flatMap((a) => (a.kind === "track" ? [`- ${plainMarkdown(a.name)}: ${a.at} (${a.low} to ${a.high})`] : []))),
      ...list("Crew", story.crew.map((c) => `- ${[c.name?.trim() || "(unnamed)", ...[c.concept, c.profession].filter(Boolean)].map((t) => plainMarkdown(t!)).join(", ")}`)),
      ...list("Threads", story.items.filter((i) => i.list === "thread").map((i) => `- [${i.done ? "x" : " "}] ${plainMarkdown(i.text)}`)),
      ...list("Cast", story.items.filter((i) => i.list === "cast").map((i) => `- ${[i.text, i.attitude && `Attitude: ${i.attitude}`, i.location && `Location: ${i.location}`].filter(Boolean).map(plainMarkdown).join(" / ")}`)),
    ]
      .filter(Boolean)
      .join("\n\n") + "\n"
  );
}
