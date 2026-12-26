// Rolling a solo roll again (ADR 0014): what a roll keeps so that it can be taken back, which roll can be, and what the
// player is told first. Only the newest entry of the story, so nothing has been built on its result.
import { crewMember, crewName, setStyle } from "./crew";
import { joinNotes } from "./removal";
import { JOB_DICE, diceFor, stepDown, type Meters } from "./proxie";
import type { DocNode } from "./journal";
import type { DieSize } from "./roll";

// The adventure's own row, as an event found it and as it left it.
export type Levels = Meters & { edge: number; spendDue: boolean; openEventId: string | null };
export type Ask = { key: string; id: string; body: Record<string, unknown> }; // the request that made the roll
export type Undo = { was: Levels; now: Levels; style?: { id: string; by: number }; items?: string[]; ask?: Ask };
type Row = { id: string; seq: number; kind: string; data: any; undo: Undo };
// style: what the player spent on it, which they may spend again. sizes: the dice to type in, with that Style and without.
export type Reroll = { seq: number; says: string[]; style: number; sizes: DieSize[]; plainSizes: DieSize[] };
export type Rewind = Reroll & { rows: Row[]; ask: Ask };
type Adventure = Meters & { id: string; seq: number; edge: number; spendDue: number; openEventId: string | null };

export const levelsOf = (a: Adventure): Levels => ({ surveillance: a.surveillance, survival: a.survival, edge: a.edge, spendDue: a.spendDue === 1, openEventId: a.openEventId });
const same = (a: Levels, b: Levels) => (Object.keys(a) as (keyof Levels)[]).every((k) => a[k] === b[k]);

// The routes whose rolls can be made again. A keyword search is not one: it has its own single reroll (p.7).
const ROUTES = ["POST queries", "POST queries/id/push", "POST queries/id/accept", "POST spends", "POST jobs", "POST jobs/id/take", "POST doctrines", "POST tables", "POST downtimes"];
export const canRepeat = (key: string) => ROUTES.includes(key);

function sizesOf({ kind, data: d }: Row): DieSize[] {
  if (kind === "spend" || kind === "take" || kind === "downtime" || (kind === "doctrine" && d.roll)) return [10];
  if (kind === "job") return d.own ? [] : JOB_DICE;
  return kind === "query" || kind === "push" || kind === "table" ? d.dice.map((die: { size: DieSize }) => die.size) : [];
}

// The newest events, if their results still stand as they left them.
export async function newestRolls(env: Env, a: Adventure): Promise<Row[]> {
  const { results } = await env.DB.prepare("SELECT id, seq, kind, data, undo FROM solo_event WHERE campaign_id = ? AND seq > ? AND removed_by IS NULL AND undo IS NOT NULL ORDER BY seq DESC")
    .bind(a.id, a.seq - 2)
    .all<{ id: string; seq: number; kind: string; data: string; undo: string }>();
  const rows = results.map((r) => ({ ...r, data: JSON.parse(r.data), undo: JSON.parse(r.undo) as Undo }));
  return rows[0]?.seq === a.seq && same(rows[0].undo.now, levelsOf(a)) ? rows : [];
}

export async function findReroll(env: Env, a: Adventure): Promise<Rewind | null> {
  const [last, before] = await newestRolls(env, a);
  if (!last?.undo.ask) return null;
  let rows = [last];
  if (last.kind === "accept") {
    // Accepting a NO is no roll of its own, so the question goes with it, unless something came between them.
    if (before?.id === last.data.queryId && before.undo.ask && same(before.undo.now, last.undo.was)) rows = [last, before];
    else if (!last.data.twist) return null;
  }
  const first = rows[rows.length - 1];
  const sizes = sizesOf(first);
  if (!sizes.length && first.kind !== "accept") return null;

  const { was } = first.undo;
  const says: string[] = [];
  for (const [level, name] of [["surveillance", "Surveillance"], ["survival", "Survival"], ["edge", "System Edge"]] as const) {
    if (was[level] !== a[level]) says.push(`${name} goes from ${a[level]} back to ${was[level]}.`);
  }
  const { style: moved } = first.undo;
  const styled = first.data.styled === true;
  const member = moved || styled ? await crewMember(env, a.id, moved?.id ?? first.data.by?.id ?? "") : null;
  if (member && styled) says.push(`${crewName(member)} gets back the 1 Style spent${moved ? "" : ", and loses the 1 Style gained"}.`);
  else if (member && moved && moved.by > 0) says.push(`${crewName(member)} loses the ${moved.by} Style gained.`);
  if (rows.some((r) => r.data.twist)) says.push("Its twist goes too.");
  if (first.undo.items?.length) says.push("What the job added to Threads and Cast is written again.");
  if (rows.length > 1) says.push("The NO you accepted goes, and the question is rolled again from the start.");
  return { seq: first.seq, rows, ask: first.undo.ask!, says, style: Number(styled), sizes, plainSizes: styled ? diceFor(stepDown(first.data.confidence)) : sizes };
}

// The adventure as it stood before the roll. False if it changed under us. What was written after the roll waits for the new one.
export async function takeBack(env: Env, a: Adventure, { rows }: Rewind): Promise<boolean> {
  const first = rows[rows.length - 1];
  const { was, style, items } = first.undo;
  const member = style && (await crewMember(env, a.id, style.id));
  const { results: notes } = await env.DB.prepare("SELECT after_seq AS seq, content FROM solo_note WHERE campaign_id = ? AND after_seq IN (?, ?) ORDER BY after_seq").bind(a.id, first.seq, a.seq).all<{ seq: number; content: string }>();
  const late = rows.length > 1 && notes.find((n) => n.seq === a.seq);
  const early = notes.find((n) => n.seq === first.seq);
  const note = late && (early ? JSON.stringify(joinNotes(JSON.parse(early.content) as DocNode, JSON.parse(late.content) as DocNode)) : late.content);
  try {
    await env.DB.batch([
      // seq may not be NULL, so a second request for the same reroll fails here and changes nothing.
      env.DB.prepare("UPDATE solo_adventure SET surveillance = ?1, survival = ?2, edge = ?3, spend_due = ?4, open_event_id = ?5, seq = IIF(seq = ?6 AND EXISTS (SELECT 1 FROM solo_event WHERE id = ?7), ?8, NULL) WHERE campaign_id = ?9")
        .bind(was.surveillance, was.survival, was.edge, Number(was.spendDue), was.openEventId, a.seq, rows[0].id, first.seq - 1, a.id),
      env.DB.prepare("DELETE FROM solo_event WHERE campaign_id = ? AND seq >= ?").bind(a.id, first.seq),
      ...(member ? [setStyle(env, member.id, Math.max(0, member.style - style.by))] : []),
      ...(items ? [env.DB.prepare("DELETE FROM solo_item WHERE campaign_id = ? AND id IN (SELECT value FROM json_each(?))").bind(a.id, JSON.stringify(items))] : []),
      ...(note
        ? [
            env.DB.prepare("DELETE FROM solo_note WHERE campaign_id = ? AND after_seq = ?").bind(a.id, a.seq),
            env.DB.prepare("INSERT INTO solo_note (campaign_id, after_seq, content, rev, updated_at) VALUES (?, ?, ?, 1, ?) ON CONFLICT (campaign_id, after_seq) DO UPDATE SET content = excluded.content, rev = rev + 1, updated_at = excluded.updated_at").bind(a.id, first.seq, note, Date.now()),
          ]
        : []),
    ]);
  } catch (e) {
    if (/NOT NULL constraint failed: solo_adventure.seq/.test(String(e))) return false;
    throw e;
  }
  return true;
}
