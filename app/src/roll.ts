// The roll rules (rulebook chapter 11) as one pure module: no I/O, no clock, and the
// random source is a parameter so tests can fix every die.
//
// Shapes are stored as JSON in the roll table (migrations/0008_rolls.sql), so a later push
// (ticket #26) can read a stored roll, re-roll some dice and write the roll back. Dice carry
// a `kind` for that: base dice are the attribute and skill dice; accuracy, datalink and helper
// dice (ticket #27) are added as new kinds and are never re-rolled by a push.

export type DieSize = 6 | 8 | 10 | 12;
export type DieKind = "base" | "accuracy" | "datalink" | "helper";
export const MAX_HELPERS = 3;
export const MAX_STEPS = 6; // the largest step modifier either way
export type Random = () => number; // a float in [0, 1)

export const DIE_SIZES: readonly DieSize[] = [6, 8, 10, 12];

export interface DieResult {
  size: DieSize;
  value: number;
  kind: DieKind;
}

export type Attribute = "body" | "flex" | "tech" | "cool";

export interface RollRequest {
  dice: DieSize[]; // the base dice as the sheet shows them (at most two; none when the attribute is below D6)
  modifier: number; // net steps, positive up, negative down; applies to the base dice only
  accuracyDie?: DieSize; // a weapon's accuracy die, rolled and counted, never re-rolled
  datalinkDie?: DieSize; // a hacking datalink die, likewise
  helpers?: DieSize[]; // up to three helpers, each rolling only their skill die
  attribute?: Attribute; // the attribute rolled: decides a push's Condition
  gear?: boolean; // an item is used: a push 1 is a jam, and a failed push rolls its reliability
  reliabilityDie?: DieSize; // the item's reliability die
  passive?: boolean; // a passive roll cannot be pushed
}

export interface RollResult {
  dice: DieResult[]; // after stepping, highest first
  zeroDice: boolean; // nothing left to roll: 2D6 rolled and both must succeed
  successes: number;
  success: boolean;
  mishap: boolean; // any base die shows a 1
  extraMishap: boolean; // an accuracy, datalink or helper die shows a 1; not a mishap for the roller
  passive: boolean;
  style: number; // surplus step-ups, 1 Style each
  push?: PushRecord; // written once, by a push (ticket #26)
}

// One Step up: the higher die first until it is a D12, then the other. Surplus when both are D12
// (or the pool has one D12 and nothing else). A step up from no dice at all makes a D6.
function stepUp(dice: DieSize[]): { dice: DieSize[]; surplus: boolean } {
  if (dice.length === 0) return { dice: [6], surplus: false };
  const next = [...dice].sort((a, b) => b - a);
  const i = next.findIndex((d) => d < 12);
  if (i === -1) return { dice: next, surplus: true };
  next[i] = (next[i] + 2) as DieSize;
  return { dice: next.sort((a, b) => b - a), surplus: false };
}

// One Step down: the lower die first; a D6 stepped down is removed.
function stepDown(dice: DieSize[]): DieSize[] {
  const next = [...dice].sort((a, b) => a - b);
  if (next.length === 0) return next;
  if (next[0] === 6) next.shift();
  else next[0] = (next[0] - 2) as DieSize;
  return next.sort((a, b) => b - a);
}

// The dice a request rolls after its modifier, and the Style the step-ups beyond two D12s give.
export function applySteps(dice: DieSize[], modifier: number): { dice: DieSize[]; style: number } {
  let pool = [...dice].sort((a, b) => b - a);
  let style = 0;
  for (let n = 0; n < modifier; n++) {
    const up = stepUp(pool);
    pool = up.dice;
    if (up.surplus) style++;
  }
  for (let n = 0; n > modifier; n--) pool = stepDown(pool);
  return { dice: pool, style };
}

// 6 or higher is one success; 10 or higher on a D10 or D12 is two.
export const successesOf = (value: number, size: DieSize): number => (value >= 10 && size >= 10 ? 2 : value >= 6 ? 1 : 0);

// Zero dice: the two base D6 must both succeed for one success. Accuracy, datalink and helper
// dice always add their own successes on top.
function countSuccesses(dice: DieResult[], zeroDice: boolean): number {
  const base = dice.filter((d) => d.kind === "base");
  const extra = dice.filter((d) => d.kind !== "base");
  const baseSuccesses = zeroDice
    ? base.every((d) => d.value >= 6) ? 1 : 0
    : base.reduce((sum, d) => sum + successesOf(d.value, d.size), 0);
  return extra.reduce((sum, d) => sum + successesOf(d.value, d.size), baseSuccesses);
}

export function roll(request: RollRequest, random: Random): RollResult {
  const stepped = applySteps(request.dice, request.modifier);
  const zeroDice = stepped.dice.length === 0;
  const sizes: DieSize[] = zeroDice ? [6, 6] : stepped.dice;
  const rollDie = (size: DieSize, kind: DieKind): DieResult => ({ size, value: 1 + Math.floor(random() * size), kind });
  const base = sizes.map((size) => rollDie(size, "base"));
  const extra: DieResult[] = [];
  if (request.accuracyDie) extra.push(rollDie(request.accuracyDie, "accuracy"));
  if (request.datalinkDie) extra.push(rollDie(request.datalinkDie, "datalink"));
  for (const size of request.helpers ?? []) extra.push(rollDie(size, "helper"));
  const successes = countSuccesses([...base, ...extra], zeroDice);
  return {
    dice: [...base, ...extra],
    zeroDice,
    successes,
    success: successes > 0,
    mishap: base.some((d) => d.value === 1),
    extraMishap: extra.some((d) => d.value === 1),
    passive: request.passive === true,
    style: stepped.style,
  };
}

export interface PushRecord {
  before: DieResult[];
  after: DieResult[]; // every die, re-rolled base dice and kept others, which all count
  successes: number;
  success: boolean;
  anyOne: boolean; // a 1 on any die after the push
  noIllEffect: boolean; // success with no 1s
  surplusSuccesses: number; // successes beyond the first, which can buy Style
  condition: "physical" | "mental" | null; // failed push: BODY and FLEX physical, TECH and COOL mental
  styleGained: number; // 1 on a failed push
  fumble: boolean; // a 1 after the push, without gear
  jam: boolean; // a 1 after the push, with gear
  reliability: { die: DieSize; value: number; drops: boolean } | null; // failed push with gear and a reliability die
}

// Why a stored roll cannot be pushed, or null when it can.
export function pushRefusal(request: RollRequest, result: RollResult): string | null {
  if (result.push) return "This roll has already been pushed";
  if (request.passive) return "A passive roll cannot be pushed";
  if (result.dice.some((d) => d.kind === "base" && d.value === 1)) return "A mishap on the base dice stops a push";
  return null;
}

// Re-rolls the base dice only (accuracy, datalink and helper dice keep their values).
export function push(request: RollRequest, result: RollResult, random: Random): PushRecord {
  const before = result.dice;
  const after = before.map((d) => (d.kind === "base" ? { ...d, value: 1 + Math.floor(random() * d.size) } : d));
  const successes = countSuccesses(after, result.zeroDice);
  const success = successes > 0;
  // Only base dice count: a 1 on an accuracy, datalink or helper die is not a mishap for the roller.
  const anyOne = after.some((d) => d.kind === "base" && d.value === 1);
  const gear = request.gear === true;
  let reliability: PushRecord["reliability"] = null;
  if (!success && gear && request.reliabilityDie) {
    const value = 1 + Math.floor(random() * request.reliabilityDie);
    reliability = { die: request.reliabilityDie, value, drops: value === 1 };
  }
  return {
    before,
    after,
    successes,
    success,
    anyOne,
    noIllEffect: success && !anyOne,
    surplusSuccesses: success ? successes - 1 : 0,
    condition: success || !request.attribute ? null : request.attribute === "body" || request.attribute === "flex" ? "physical" : "mental",
    styleGained: success ? 0 : 1,
    fumble: anyOne && !gear,
    jam: anyOne && gear,
    reliability,
  };
}

// A float in [0, 1) from the platform's cryptographic generator.
export const cryptoRandom: Random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
