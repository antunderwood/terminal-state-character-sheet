// Taking something out of a solo journal, and putting it back (ADR 0013). Which entries go together, which numbers can
// safely go back to what they were, and what the player is told before anything happens.
import { noteMarkdown, type DocNode, type StoryEvent } from "./journal";
import { ARMED_AT } from "./proxie";

export type Level = "surveillance" | "survival" | "edge";
export type Levels = Record<Level, number>;
export type Note = { afterSeq: number; content: DocNode };
export type LoggedEvent = StoryEvent & { removedBy: string | null };
// back: the numbers put back, from what they were to what they became. due: the system stopped owing a spend. open: the
// number of a question that was still waiting to be accepted or pushed.
export type Removal = { notes: Note[]; back: Partial<Record<Level, { from: number; to: number }>>; due: boolean; open: number | null };
export type Plan = Removal & { events: LoggedEvent[]; says: string[] };

export const LEVELS: Record<Level, string> = { surveillance: "Surveillance", survival: "Survival", edge: "System Edge" };
const NAMES = Object.keys(LEVELS) as Level[];

// What an event did to a number. Some older events did not keep both ends.
type Change = { level: Level; from?: number; to?: number; by?: number };
function changesOf({ kind, data: d }: StoryEvent): Change[] {
  const meters = (from: Partial<Levels> | undefined, to: Partial<Levels>): Change[] =>
    (["surveillance", "survival"] as const).filter((m) => from?.[m] !== to[m]).map((m) => ({ level: m, from: from?.[m], to: to[m] }));
  if (kind === "meters") return meters(d.from, d.to);
  if (kind === "close") return [...meters(d.from, d.to), ...(d.emptied ? [{ level: "edge" as const, from: d.emptied, to: 0 }] : [])];
  if (kind === "take") return d.meters ? meters(d.from, d.meters) : [];
  if (kind === "push") return d.raised ? [{ level: d.meter, by: 1 }] : [];
  if (kind === "edge" || kind === "spend") return [...(d.from === d.to ? [] : [{ level: "edge" as const, from: d.from, to: d.to }]), ...(d.meters ? meters(d.meters.from, d.meters.to) : [])];
  if (kind === "style" || (kind === "query" && d.styled)) return [{ level: "edge", to: d.edge, by: 1 }];
  if (kind === "roll") {
    const spent = (d.also as string[]).map((line) => /^(\d+) Style spent/.exec(line)?.[1]).find(Boolean);
    return spent ? [{ level: "edge", to: d.edge, by: Number(spent) }] : [];
  }
  return [];
}

// Where a number stood before the group, or why nobody can say. Walks back from what it is now, so a change made since
// is noticed even when its own entry has been removed.
function before(level: Level, now: number, group: LoggedEvent[], rest: LoggedEvent[]): number | "changed" | "unknown" | null {
  const of = (e: LoggedEvent) => changesOf(e).filter((c) => c.level === level);
  const first = group.find((e) => of(e).length);
  if (!first) return null;
  if (rest.some((e) => e.seq > first.seq && of(e).length)) return "changed";
  let value = now;
  for (const change of group.flatMap(of).reverse()) {
    if (change.to !== undefined && change.to !== value) return "changed";
    const was = change.from ?? (change.by === undefined ? undefined : value - change.by);
    if (was === undefined) return "unknown";
    if (was < 0) return "changed";
    value = was;
  }
  return value;
}

// Whether an armed system still has to spend, going by the story alone (p.12): see spendsAfter in solo.ts.
function owes(events: LoggedEvent[]): boolean {
  let due = false;
  for (const { kind, data: d } of events) {
    if (kind === "spend") due = false;
    const query = kind === "query" ? d : kind === "accept" || kind === "push" ? events.find((e) => e.id === d.queryId)?.data : null;
    if (query && !(kind === "query" && d.open) && !!query.check !== !!d.twist) due = true;
  }
  return due;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const isWriting = (note: Note) => noteMarkdown(note.content) !== "";

type Story = Levels & { openEventId: string | null; spendDue: boolean; events: LoggedEvent[]; notes: Note[] };

// what: an event's id, or {note} for a piece of writing. An answer goes with its question, and a scene with all that is in it.
export function planRemoval(story: Story, what: { id: string } | { note: number }): Plan | null {
  const plan: Plan = { events: [], notes: [], back: {}, due: false, open: null, says: [] };
  const { says } = plan;
  if ("note" in what) {
    plan.notes = story.notes.filter((n) => n.afterSeq === what.note && isWriting(n));
    says.push("Only this writing goes. Nothing else changes.");
    return plan.notes.length ? plan : null;
  }
  const live = story.events.filter((e) => !e.removedBy);
  const asked = live.find((e) => e.id === what.id);
  const target = asked?.data.queryId ? live.find((e) => e.id === asked.data.queryId) : asked;
  if (!target) return null;
  const scene = target.kind === "scene";
  if (scene) {
    const end = live.find((e) => e.kind === "scene" && e.seq > target.seq)?.seq ?? Infinity;
    const inside = (seq: number) => seq >= target.seq && seq < end;
    plan.events = live.filter((e) => inside(e.seq));
    plan.notes = story.notes.filter((n) => inside(n.afterSeq));
    const entries = plan.events.filter((e) => e !== target && !e.data.queryId).length;
    says.push(`The whole scene goes, with ${entries ? count(entries, "entry", "entries") : "no entries"} and ${count(plan.notes.filter(isWriting).length, "piece", "pieces")} of writing.`);
  } else {
    plan.events = live.filter((e) => e === target || e.data.queryId === target.id);
    if (story.notes.some((n) => plan.events.some((e) => e.seq === n.afterSeq) && isWriting(n))) says.push("What you wrote after it stays.");
  }
  const rest = live.filter((e) => !plan.events.includes(e));
  const has = (...kinds: string[]) => plan.events.some((e) => kinds.includes(e.kind));

  const open = plan.events.find((e) => e.id === story.openEventId);
  if (open) {
    plan.open = open.seq;
    says.push("Its answer is still waiting to be accepted or pushed. That goes too.");
  }
  if (!scene) {
    const thisScene = !rest.some((e) => e.kind === "scene" && e.seq > target.seq);
    if (target.data.check && thisScene) says.push("The scene will need its Check again.");
    else if (has("query", "keywords")) says.push("You can ask the same thing again.");
    if (has("close") && thisScene) says.push("The scene is open again, and can be closed again.");
  }
  plan.due = story.spendDue && owes(live) && !owes(rest);
  if (plan.due) says.push("The system no longer owes the spend this led to.");
  if (has("doctrine")) says.push("Its doctrine leaves the Opposition panel too.");

  // What an entry did elsewhere stays, and the player is told where to change it.
  if (plan.events.some((e) => e.kind === "roll" || e.kind === "style" || e.data.styled || e.data.style)) says.push("Character sheets stay as they are, with any Style or Conditions this spent, gained or caused. Change them on the sheet.");
  if (has("job", "take", "decline", "surface", "finish", "debrief")) says.push("The job stays as the Job panel shows it. What it added to Threads and Cast stays too.");
  if (plan.events.some((e) => e.kind === "debrief" && e.data.members.some((m: { onSheet?: boolean }) => m.onSheet))) says.push("The AP and Rep stay on the character sheets, as they were earned. To change them, open the sheet and press Edit.");
  if (has("secret")) says.push("The secret counts as out. It does not go back to your held secrets.");
  if (has("track")) says.push("The track stays where it is. Move it in the Scenario panel.");
  for (const level of NAMES) {
    const was = before(level, story[level], plan.events, rest);
    if (typeof was === "number") {
      if (was !== story[level]) plan.back[level] = { from: was, to: story[level] };
    } else if (was) says.push(`${LEVELS[level]} stays at ${story[level]}. ${was === "changed" ? "It has changed again since, so it cannot safely be put back." : "This entry did not keep what it was before."} Change it in the Pressure panel if you need to.`);
  }
  return plan;
}

// The adventure's own row after something was taken out. putBack: the player asked for the numbers to go back as well.
export function levelsWithout(story: Story, plan: Plan, putBack: boolean): Levels & { spendDue: boolean } {
  const levels = Object.fromEntries(NAMES.map((l) => [l, (putBack ? plan.back[l]?.from : undefined) ?? story[l]])) as Levels;
  return { ...levels, spendDue: story.spendDue && !plan.due && levels.edge >= ARMED_AT };
}

// ... and after it was put back. A number that has moved in between is left alone and named in kept.
export function levelsAgain(now: Levels & { spendDue: boolean }, removal: Removal): Levels & { spendDue: boolean; kept: string[] } {
  const levels = { surveillance: now.surveillance, survival: now.survival, edge: now.edge };
  const kept: string[] = [];
  for (const level of NAMES) {
    const moved = removal.back[level];
    if (!moved) continue;
    if (now[level] === moved.from) levels[level] = moved.to;
    else kept.push(`${LEVELS[level]} stays at ${now[level]}`);
  }
  return { ...levels, spendDue: (now.spendDue || removal.due) && levels.edge >= ARMED_AT, kept };
}

// Writing put back where something new was written since goes before it, so neither is lost.
export const joinNotes = (old: DocNode, since: DocNode | undefined): DocNode =>
  since && isWriting({ afterSeq: 0, content: since }) ? { ...old, content: [...(old.content ?? []), ...(since.content ?? [])] } : old;
