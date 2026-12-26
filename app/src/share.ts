// Showing a solo adventure to someone else (ADR 0008): what a view-only link may see, and an adventure as a backup file.
import { crewName, type CrewMember } from "./crew";
import { isJournalDoc, type DocNode, type Item, type StoryEvent } from "./journal";
import type { JobOffer } from "./proxie";
import { ARMED_AT, MAX_METER } from "./proxie";
import type { Aid } from "./scenario";
import { LEVELS, type Removal } from "./removal";
import { sheetProblem } from "./sheet-validation";

type Note = { afterSeq: number; content: DocNode };
type Told = StoryEvent & { createdAt: number; removedBy?: string };
type Levels = { surveillance: number; survival: number; edge: number };

// ---- The view-only page ----
// Named field by field, so something new is not shown until it is added here.
export function viewerStory(a: Levels & { name: string; crew: CrewMember[]; job: { offer: JobOffer; taken: unknown } | null; aids: Aid[]; events: Told[]; notes: Note[]; items: Item[] }) {
  return {
    name: a.name,
    surveillance: a.surveillance,
    survival: a.survival,
    edge: a.edge,
    crew: a.crew.map((c) => ({ name: crewName(c), concept: c.concept, profession: c.profession, health: c.health, resolve: c.resolve, firewall: c.firewall, style: c.style })),
    job: a.job?.taken ? { offer: a.job.offer } : null,
    tracks: a.aids.flatMap((t) => (t.kind === "track" ? [{ name: t.name, at: t.at, high: t.high, note: t.notes[t.at] ?? "" }] : [])),
    // Taking a job rolls its lie, which the player holds until a "surface" event tells it.
    events: a.events.map((e) => (e.kind === "take" ? { ...e, data: { ...e.data, lie: undefined } } : e)),
    notes: a.notes.map(({ afterSeq, content }) => ({ afterSeq, content })),
    items: a.items.map(({ list, text, attitude, location, done }) => ({ list, text, attitude, location, done })),
  };
}

// ---- Backup files ----
export const MAX_BACKUP_CHARS = 5_000_000;
const MAX_STORY_BYTES = 1_900_000; // D1 takes at most 2 MB in one value

type Sheet = Record<string, unknown>;
export type Backup = Levels & { terminalStateSolo: 1; name: string; spendDue: boolean; openEventId: string | null; stopLine: string; stopSeq: number; crew: Sheet[]; events: Told[]; notes: Note[]; items: Item[]; aids: Aid[]; removals: (Removal & { id: string })[] };

// Every id an event holds of another event or of a character.
function renameIds(event: Told, to: (id: string) => string): Told {
  const data = { ...event.data };
  for (const key of ["queryId", "rerollOf", "jobId"]) if (typeof data[key] === "string") data[key] = to(data[key]);
  if (typeof data.by?.id === "string") data.by = { ...data.by, id: to(data.by.id) };
  if (Array.isArray(data.members)) data.members = data.members.map((m: any) => (typeof m?.id === "string" ? { ...m, id: to(m.id) } : m));
  return { id: to(event.id), seq: event.seq, kind: event.kind, data, createdAt: event.createdAt, ...(event.removedBy && { removedBy: to(event.removedBy) }) };
}

export function backupOf(a: Omit<Backup, "terminalStateSolo" | "crew">, crew: { id: string; sheet: Sheet }[]): Backup {
  const names = new Map([...a.events.map((e) => [e.id, `e${e.seq}`] as const), ...crew.map((c, i) => [c.id, `c${i + 1}`] as const), ...a.removals.map((r, i) => [r.id, `r${i + 1}`] as const)]);
  const to = (id: string) => names.get(id) ?? "gone"; // a character who has left the crew
  return {
    terminalStateSolo: 1,
    name: a.name,
    surveillance: a.surveillance,
    survival: a.survival,
    edge: a.edge,
    spendDue: a.spendDue,
    openEventId: a.openEventId && to(a.openEventId),
    stopLine: a.stopLine,
    stopSeq: a.stopSeq,
    crew: crew.map((c) => c.sheet),
    events: a.events.map((e) => renameIds(e, to)),
    notes: a.notes.map(({ afterSeq, content }) => ({ afterSeq, content })),
    items: a.items.map(({ list, text, attitude, location, done }) => ({ list, text, attitude, location, done })),
    aids: a.aids.map(({ id: _, ...aid }) => aid as Aid),
    removals: a.removals.map((r) => ({ ...r, id: to(r.id) })),
  };
}

const isObject = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
const isText = (v: unknown, max: number, min = 0) => typeof v === "string" && v.length >= min && v.length <= max;
const every = (list: unknown, max: number, ok: (item: any, i: number) => boolean) => Array.isArray(list) && list.length <= max && list.every((item, i) => isObject(item) && ok(item, i));

// The backup with new ids for its events and crew, or null for anything that is not one.
export function readBackup(value: unknown, kinds: readonly string[]): (Backup & { crewIds: string[] }) | null {
  if (!isObject(value) || value.terminalStateSolo !== 1) return null;
  const b = { ...value, removals: value.removals ?? [], stopLine: value.stopLine ?? "", stopSeq: value.stopSeq ?? 0 } as Backup; // older files have none of these
  const isNote = (n: any) => isCount(n.afterSeq, b.events.length) && isJournalDoc(n.content);
  const sound =
    isText(b.name, 100, 1) &&
    isCount(b.surveillance, MAX_METER) &&
    isCount(b.survival, MAX_METER) &&
    isCount(b.edge, 99) &&
    typeof b.spendDue === "boolean" &&
    isText(b.stopLine, 300) &&
    isCount(b.stopSeq, b.events.length) &&
    (!b.spendDue || b.edge >= ARMED_AT) &&
    every(b.crew, 20, (sheet) => !sheetProblem(sheet)) &&
    every(b.events, 100_000, (e, i) => e.id === `e${i + 1}` && e.seq === i + 1 && kinds.includes(e.kind) && isObject(e.data) && isCount(e.createdAt, Number.MAX_SAFE_INTEGER)) &&
    every(b.removals, 100_000, (r, i) =>
      r.id === `r${i + 1}` &&
      every(r.notes, b.events.length + 1, isNote) &&
      isObject(r.back) && Object.entries(r.back).every(([level, m]) => Object.hasOwn(LEVELS, level) && isObject(m) && [m.from, m.to].every((v) => isCount(v, level === "edge" ? 99 : MAX_METER))) &&
      typeof r.due === "boolean" &&
      (r.open === null || b.events.some((e) => e.seq === r.open && e.kind === "query" && e.removedBy === r.id)) &&
      (r.notes.length > 0 || b.events.some((e) => e.removedBy === r.id))) &&
    b.events.every((e) => e.removedBy === undefined || b.removals.some((r) => r.id === e.removedBy)) &&
    (b.openEventId === null || b.events.some((e) => e.id === b.openEventId && e.kind === "query" && !e.removedBy)) &&
    every(b.notes, b.events.length + 1, isNote) &&
    new Set(b.notes.map((n) => n.afterSeq)).size === b.notes.length &&
    every(b.items, 200, (i) => (i.list === "thread" || i.list === "cast") && isText(i.text, 300, 1) && isText(i.attitude, 300) && isText(i.location, 300) && typeof i.done === "boolean") &&
    every(b.aids, 50, (a) =>
      a.kind === "secret"
        ? isText(a.text, 1000, 1) && isCount(a.seq, b.events.length) && typeof a.surfaced === "boolean"
        : a.kind === "track" && isText(a.name, 100, 1) && [a.low, a.high, a.at].every(Number.isInteger) && a.low <= a.at && a.at <= a.high && a.high - a.low <= 200 && isObject(a.notes) && Object.values(a.notes).every((n) => isText(n, 300)),
    );
  if (!sound || new TextEncoder().encode(JSON.stringify([b.events, b.notes, b.removals])).length > MAX_STORY_BYTES) return null;
  const crewIds = b.crew.map(() => crypto.randomUUID());
  const ids = new Map([...b.events.map((e) => [e.id, crypto.randomUUID()] as const), ...crewIds.map((id, i) => [`c${i + 1}`, id] as const), ...b.removals.map((r) => [r.id, crypto.randomUUID()] as const)]);
  const to = (id: string) => ids.get(id) ?? "gone";
  return { ...b, crewIds, openEventId: b.openEventId && to(b.openEventId), events: b.events.map((e) => renameIds(e, to)), removals: b.removals.map(({ notes, back, due, open, id }) => ({ id: to(id), notes, back, due, open })) };
}
