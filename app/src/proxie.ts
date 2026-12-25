// The PROXIE solo rules for questions and twists (Alpha v2, pp.3 to 10). No I/O.
import type { DieSize, Random } from "./roll";
import { ACTIONS, EDGE_SPENDS, JOB_ASKS, JOB_CLIENTS, JOB_LOCATIONS, JOB_PAYOUTS, SUBJECTS, TWISTS, type SpendContext, type Twist } from "./proxie-tables";

export const CONFIDENCES = ["very-unlikely", "unlikely", "even", "likely", "near-certain"] as const;
export type Confidence = (typeof CONFIDENCES)[number];
export const METERS = ["surveillance", "survival"] as const;
export type Meter = (typeof METERS)[number];
export type Meters = Record<Meter, number>;
export type Answer = "yes-and" | "yes" | "no" | "no-but" | "no-and";
export const MAX_METER = 12;

const DICE: Record<Confidence, DieSize[]> = { "very-unlikely": [6], unlikely: [8], even: [10], likely: [12], "near-certain": [12, 12] };

export type QueryRoll = {
  dice: { size: DieSize; value: number }[];
  value: number; // the die that is read: the higher of two (p.4)
  answer: Answer;
  style: number; // 1 for a maximum roll (p.5)
};
export type TwistRoll = Twist & { meter: Meter; roll: number };

export const rollDie = (size: number, random: Random) => 1 + Math.floor(random() * size);
export const diceFor = (confidence: Confidence): DieSize[] => DICE[confidence];

// Neither end of the ladder can be pushed (p.4), so these have no smaller die.
export const pushDie = (confidence: Confidence): DieSize | null =>
  confidence === "unlikely" ? 6 : confidence === "even" ? 8 : confidence === "likely" ? 10 : null;

export function readQuery(sizes: DieSize[], values: number[]): QueryRoll {
  const value = Math.max(...values);
  return {
    dice: sizes.map((size, i) => ({ size, value: values[i] })),
    value,
    answer: value >= 10 ? "yes-and" : value >= 6 ? "yes" : value >= 2 ? "no" : "no-and",
    style: value === sizes[0] ? 1 : 0,
  };
}

// A pushed roll that fails without a 1 softens to NO, BUT (p.4).
export function readPush(size: DieSize, value: number): QueryRoll {
  const read = readQuery([size], [value]);
  return { ...read, answer: read.answer === "no" ? "no-but" : read.answer };
}

// With surveillance at 4 or more, a question about a stranger's hostility or suspicion is one die lower (p.21).
// A D6 has no smaller die, so it stays (ruling in the spec).
export const STRANGER_LEVEL = 4;
export const stepDown = (confidence: Confidence): Confidence => CONFIDENCES[Math.max(0, CONFIDENCES.indexOf(confidence) - 1)];

// 1 Style buys one die up and gives up the push. Near Certain is already the top (p.5).
export const stepUp = (confidence: Confidence): Confidence | null => CONFIDENCES[CONFIDENCES.indexOf(confidence) + 1] ?? null;

export const isNo = (answer: Answer) => answer.startsWith("no");

// "Higher" is for a question that could be either (p.9). Level meters check surveillance.
export const relevantMeter = (choice: Meter | "higher", meters: Meters): Meter =>
  choice !== "higher" ? choice : meters.survival > meters.surveillance ? "survival" : "surveillance";

// A twist fires when the die that was read is equal to or under the meter (p.9).
export function checkTwist(value: number, meter: Meter, meters: Meters, random: Random): TwistRoll | null {
  if (value > meters[meter]) return null;
  const roll = rollDie(10, random);
  return { meter, roll, ...TWISTS[meter][roll - 1] };
}

export function searchKeywords(random: Random) {
  const pick = (table: readonly (readonly string[])[]) => {
    const dice = [rollDie(6, random), rollDie(6, random)];
    return { dice, word: table[dice[0] - 1][dice[1] - 1] };
  };
  return { action: pick(ACTIONS), subject: pick(SUBJECTS) };
}

// ---- Jobs (pp.14 to 16) ----
// Client, ask, target, location, payout, in the order they are rolled. The target is a word from the keyword subjects.
export const JOB_DICE: DieSize[] = [10, 10, 6, 6, 6, 6, 10];
export const jobTarget = (row: number, column: number) => ({ dice: [row, column], word: SUBJECTS[row - 1][column - 1] });
export function readJob([client, ask, row, column, district, spot, payout]: number[]) {
  const where = JOB_LOCATIONS[district - 1];
  return {
    client: { roll: client, text: JOB_CLIENTS[client - 1] },
    ask: { roll: ask, ...JOB_ASKS[ask - 1] },
    target: jobTarget(row, column),
    location: { dice: [district, spot], district: where.district, ...where.places[spot - 1] },
    payout: { roll: payout, text: JOB_PAYOUTS[payout - 1] },
  };
}
type RolledJob = ReturnType<typeof readJob> & { own?: undefined; typed: boolean; firstTarget?: string };
// A job the player made up. Only the ask is always there: the client and the payout may be empty, and the location unset.
// A long ask is kept whole in text, and name is its short form for headlines, Threads and the like.
type OwnJob = { own: true; client: { roll: null; text: string }; ask: { roll: null; name: string; text: string }; target: null; location: { district: string; name: string; sector: number } | null; payout: { roll: null; text: string }; typed: false };
export type JobOffer = RolledJob | OwnJob;
const MAX_NAME_CHARS = 60;
// What the player wrote, as a name: all of it when short, else its first line or sentence, cut at a word if that is long too.
export function shortName(text: string): string {
  const [line] = text.trim().split(/\s*\n/);
  if (line.length <= MAX_NAME_CHARS) return line;
  const sentence = /^.{15,}?(?=[.!?](\s|$))/.exec(line)?.[0];
  if (sentence && sentence.length <= MAX_NAME_CHARS) return sentence;
  return line.slice(0, MAX_NAME_CHARS + 1).replace(/\s+\S*$/, "").slice(0, MAX_NAME_CHARS) + "...";
}
export function ownJob(ask: string, client: string, sector: { number: number; name: string } | null, payout: string): OwnJob {
  const location = sector && { district: JOB_LOCATIONS.find((d) => d.places.some((p) => p.sector === sector.number))!.district, name: sector.name, sector: sector.number };
  return { own: true, client: { roll: null, text: client }, ask: { roll: null, name: shortName(ask), text: shortName(ask) === ask ? "" : ask }, target: null, location, payout: { roll: null, text: payout }, typed: false };
}
// What a job is called in a line: the ask and the place, or the ask alone.
export const jobName = (offer: JobOffer) => [offer.ask.name, offer.location?.name].filter(Boolean).join(", ");

// ---- System Edge (pp.11 to 13) ----
export const ARMED_AT = 3;
export const MAX_SENTIENCE = 5;
export type Spend = { context: SpendContext; roll: number; name: string; text: string; cost: number; held?: true; sentience?: number };

// What the system buys with a D10. sentience is the system AI's level now, for a hack. When AI Sentience costs more
// than the pool, or the AI is as awake as it gets, nothing happens and nothing is paid.
export function systemSpend(context: SpendContext, roll: number, edge: number, sentience: number): Spend {
  const { name, text, cost } = EDGE_SPENDS[context][roll - 1];
  if (cost !== "sentience") return { context, roll, name, text, cost };
  const level = sentience + 1;
  return level > MAX_SENTIENCE || level > edge ? { context, roll, name, text: "The system cannot pay for this, so it holds.", cost: 0, held: true } : { context, roll, name, text, cost: level, sentience: level };
}
