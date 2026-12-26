// The roll rules (rulebook chapter 11) as one pure module: no I/O, no clock, and the
// random source is a parameter so tests can fix every die.
//
// Shapes are stored as JSON in the roll table (migrations/0008_rolls.sql), so a later push
// (ticket #26) can read a stored roll, re-roll some dice and write the roll back. Dice carry
// a `kind` for that: base dice are the attribute and skill dice; accuracy, ammo, datalink, helper
// and Pride dice are added as new kinds. A push re-rolls all but the weapon and datalink dice.

export type DieSize = 6 | 8 | 10 | 12;
export type DieKind = "base" | "accuracy" | "ammo" | "datalink" | "helper" | "pride";
// How a weapon is used, which decides its extra dice (core pp.86, 227, 235, 236).
export const ATTACKS = ["normal", "rare", "quick", "burst", "called", "auto", "follow"] as const;
export type Attack = (typeof ATTACKS)[number];
export const NPC_REROLL = 2; // the Edge it costs the Referee to push an NPC's roll (core p.257)
export const MAX_STYLE_SPEND = 3; // Doing it With Style (core p.227)
// Rolls that are not skills: no attribute, no Steps, no push.
export const CHECKS = ["armor", "firewall", "ammo", "credit"] as const;
export type Check = (typeof CHECKS)[number];
export const MAX_FIREWALL = 20;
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

// Surveillance weighs on TECH and COOL, survival on BODY and FLEX (core p.258).
export interface Pressure {
  meter: "surveillance" | "survival";
  level: number;
  steps: number;
}
// Level 3 is one Step down, 4 two and 5 three. From 6 the table names a Lockdown or Collapse and no Steps; a ruling
// keeps the three, so that a rise never makes a roll easier.
export function pressureOn(attribute: Attribute, meters: { surveillance: number; survival: number }): Pressure | null {
  const meter = attribute === "tech" || attribute === "cool" ? "surveillance" : "survival";
  const level = meters[meter];
  return level < 3 ? null : { meter, level, steps: Math.min(level - 2, 3) };
}
// The Condition each attribute takes (core p.60).
export const CONDITIONS: Record<Attribute, string> = { body: "Wounded", flex: "Fatigued", tech: "Confused", cool: "Unnerved" };

export interface RollRequest {
  dice: DieSize[]; // the base dice as the sheet shows them (at most two; none when the attribute is below D6)
  modifier: number; // net steps, positive up, negative down; applies to the base dice only
  accuracyDie?: DieSize; // a weapon's accuracy die, rolled and counted, never re-rolled
  datalinkDie?: DieSize; // a hacking datalink die, likewise
  attack?: Attack; // how the weapon is used; without one, accuracyDie is a single die
  ammoDie?: DieSize; // the weapon's ammo die: checked after a burst, rolled instead of accuracy by "follow"
  styleSpent?: number; // Style spent before rolling: one automatic success each, and no push
  check?: Check; // a roll that is not a skill (rollCheck)
  helpers?: DieSize[]; // up to three helpers, each rolling only their skill die
  attribute?: Attribute; // the attribute rolled: decides a push's Condition
  pushes?: 2; // a talent lets this roll be pushed twice, such as Educated (core p.69)
  pride?: true; // the once-a-session re-roll of a failed roll, with an extra D12 (core p.31)
  gear?: boolean; // an item is used: a push 1 is a jam, and a failed push rolls its reliability
  reliabilityDie?: DieSize; // the item's reliability die
  pressure?: Pressure; // the Steps a Game Meter takes off, solo or in a group that uses them, on top of modifier
  passive?: boolean; // a passive roll cannot be pushed
  fabricantLowSkill?: boolean; // a Fabricant's skill below D8, which cannot be pushed (core p.58)
}

export interface RollResult {
  dice: DieResult[]; // after stepping, highest first
  zeroDice: boolean; // nothing left to roll: 2D6 rolled and both must succeed
  successes: number;
  success: boolean;
  mishap: boolean; // every base die shows a 1: both of two, or the only one (core p.224)
  extraMishap: boolean; // an accuracy, datalink or helper die shows a 1; not a mishap for the roller
  passive: boolean;
  style: number; // surplus step-ups, 1 Style each
  ammo?: { die: DieSize; value: number; empty: boolean }; // after a burst: a 1 empties the weapon and drops the ammo die one Step
  drop?: number; // a check: Steps lost, or Breach gained, for the 1s shown
  push?: PushRecord; // written by a push (ticket #26); after a second push, the second
  firstPush?: PushRecord; // the first of two pushes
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

// The weapon dice an attack adds. A rare weapon's second die does not stack with a called shot or burst.
function weaponDice(request: RollRequest): { size: DieSize; kind: DieKind }[] {
  const { attack = "normal", accuracyDie, ammoDie } = request;
  if (attack === "quick") return [];
  if (attack === "follow") return ammoDie ? [{ size: ammoDie, kind: "ammo" }] : [];
  if (!accuracyDie) return [];
  const count = attack === "rare" || attack === "burst" || attack === "called" ? 2 : 1;
  return Array.from({ length: count }, () => ({ size: accuracyDie, kind: "accuracy" as const }));
}

const isFullAuto = (request: RollRequest): boolean => request.attack === "auto" || request.attack === "follow";
const isMishap = (dice: DieResult[]): boolean => {
  const base = dice.filter((d) => d.kind === "base");
  return base.length > 0 && base.every((d) => d.value === 1);
};

export function roll(request: RollRequest, random: Random): RollResult {
  // Each full-auto attack is one Step down (core p.236).
  const stepped = applySteps(request.dice, request.modifier - (isFullAuto(request) ? 1 : 0) - (request.pressure?.steps ?? 0));
  const zeroDice = stepped.dice.length === 0;
  const sizes: DieSize[] = zeroDice ? [6, 6] : stepped.dice;
  const rollDie = (size: DieSize, kind: DieKind): DieResult => ({ size, value: 1 + Math.floor(random() * size), kind });
  const base = sizes.map((size) => rollDie(size, "base"));
  const extra: DieResult[] = [];
  for (const { size, kind } of weaponDice(request)) extra.push(rollDie(size, kind));
  if (request.datalinkDie) extra.push(rollDie(request.datalinkDie, "datalink"));
  for (const size of request.helpers ?? []) extra.push(rollDie(size, "helper"));
  if (request.pride) extra.push(rollDie(12, "pride"));
  const successes = countSuccesses([...base, ...extra], zeroDice) + (request.styleSpent ?? 0);
  const ammo = request.attack === "burst" && request.ammoDie ? rollDie(request.ammoDie, "ammo") : null;
  return {
    dice: [...base, ...extra],
    zeroDice,
    successes,
    success: successes > 0,
    mishap: isMishap(base),
    extraMishap: extra.some((d) => d.value === 1),
    passive: request.passive === true,
    style: stepped.style,
    ...(ammo ? { ammo: { die: ammo.size, value: ammo.value, empty: ammo.value === 1 } } : {}),
  };
}

// Armor (core p.243) and Firewall (p.122): each success stops one, and each 1 costs a Step of armor or
// adds a Breach if any gets through. Ammo after a fight (p.87): any 1 costs one Step. Credit (p.53): each
// 1 costs a Step of Cred.
export function rollCheck(check: Check, dice: DieSize[], random: Random): RollResult {
  const rolled = dice.map((size): DieResult => ({ size, value: 1 + Math.floor(random() * size), kind: "base" }));
  const ones = rolled.filter((d) => d.value === 1).length;
  const successes = countSuccesses(rolled, false);
  return {
    dice: rolled,
    zeroDice: false,
    successes,
    success: successes > 0,
    mishap: false,
    extraMishap: false,
    passive: false,
    style: 0,
    drop: check === "ammo" ? Math.min(ones, 1) : ones,
  };
}

export interface PushRecord {
  before: DieResult[];
  after: DieResult[]; // every die, re-rolled or kept, which all count
  successes: number;
  success: boolean;
  anyOne: boolean; // a 1 on any of the roller's own dice after the push
  noIllEffect: boolean; // success with no 1s
  surplusSuccesses: number; // successes beyond the first, which can buy Style
  condition: "physical" | "mental" | null; // failed push: BODY and FLEX physical, TECH and COOL mental
  styleGained: number; // 1 on a failed push
  fumble: boolean; // a 1 after the push, without gear
  jam: boolean; // a 1 after the push, with gear
  reliability: { die: DieSize; value: number; drops: boolean } | null; // failed push with gear and a reliability die
  glitch?: { bonus: number }; // a 1 after pushing a hack: one D10 on the Glitch table, +1 for each further 1 (core p.124)
}

// Why a stored roll cannot be pushed, or null when it can.
export function pushRefusal(request: RollRequest, result: RollResult): string | null {
  if (result.push && (request.pushes !== 2 || result.firstPush)) return "This roll has already been pushed";
  if (request.pride) return "A Pride re-roll cannot be pushed";
  if (request.passive) return "A passive roll cannot be pushed";
  if (request.fabricantLowSkill) return "A Fabricant can only push a skill of D8 or better";
  if (request.check) return "This kind of roll cannot be pushed";
  if (request.styleSpent) return "A roll cannot be pushed after spending Style on it";
  if (isFullAuto(request)) return "A full-auto attack cannot be pushed";
  if (isMishap(result.dice)) return "A mishap on the base dice stops a push";
  return null;
}

// Re-rolls every die except the weapon and datalink dice (core p.225). A second push starts from the first one's dice.
const KEPT: readonly DieKind[] = ["accuracy", "ammo", "datalink"];
export function push(request: RollRequest, result: RollResult, random: Random): PushRecord {
  const before = result.push?.after ?? result.dice;
  const after = before.map((d) => (KEPT.includes(d.kind) ? d : { ...d, value: 1 + Math.floor(random() * d.size) }));
  const successes = countSuccesses(after, result.zeroDice);
  const success = successes > 0;
  // Any of the roller's own dice counts, re-rolled or not (core p.225); a helper's die is not theirs.
  const ones = after.filter((d) => d.kind !== "helper" && d.value === 1).length;
  const anyOne = ones > 0;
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
    ...(anyOne && request.datalinkDie ? { glitch: { bonus: ones - 1 } } : {}),
  };
}

// A float in [0, 1) from the platform's cryptographic generator.
export const cryptoRandom: Random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
