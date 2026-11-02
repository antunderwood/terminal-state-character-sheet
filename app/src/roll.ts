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
export type Random = () => number; // a float in [0, 1)

export const DIE_SIZES: readonly DieSize[] = [6, 8, 10, 12];

export interface DieResult {
  size: DieSize;
  value: number;
  kind: DieKind;
}

export interface RollRequest {
  dice: DieSize[]; // the base dice as the sheet shows them (at most two; none when the attribute is below D6)
  modifier: number; // net steps, positive up, negative down; applies to the base dice only
  accuracyDie?: DieSize; // a weapon's accuracy die, rolled and counted, never re-rolled
  datalinkDie?: DieSize; // a hacking datalink die, likewise
  helpers?: DieSize[]; // up to three helpers, each rolling only their skill die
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
}

// One Step up: the higher die first until it is a D12, then the other. Surplus when both are D12
// (or there is no die left to raise).
function stepUp(dice: DieSize[]): { dice: DieSize[]; surplus: boolean } {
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
  const baseSuccesses = zeroDice
    ? base.every((d) => d.value >= 6) ? 1 : 0
    : base.reduce((sum, d) => sum + successesOf(d.value, d.size), 0);
  const successes = extra.reduce((sum, d) => sum + successesOf(d.value, d.size), baseSuccesses);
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

// A float in [0, 1) from the platform's cryptographic generator.
export const cryptoRandom: Random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
