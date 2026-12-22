// The PROXIE solo rules for questions and twists (Alpha v2, pp.3 to 10). No I/O.
import type { DieSize, Random } from "./roll";
import { ACTIONS, SUBJECTS, TWISTS, type Twist } from "./proxie-tables";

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
