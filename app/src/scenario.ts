// What a printed scenario asks the player to keep (PROXIE pp.34 to 36): secrets held until they surface, tracks that move
// a step at a time, and tables that only want a roll. The words are the player's own.
import type { DieSize } from "./roll";

export type Secret = { text: string; seq: number; surfaced: boolean }; // seq: the last event when it was written down
export type Track = { name: string; low: number; high: number; at: number; notes: Record<string, string> };
export type Aid = { id: string } & (({ kind: "secret" } & Secret) | ({ kind: "track" } & Track));

const MAX_STEPS = 40;
const FURTHEST = 99;
const MAX_STEP_NOTE = 300;

export const TABLE_DICE: Record<string, DieSize[]> = { d6: [6], d8: [8], d10: [10], d12: [12], "2d6": [6, 6], "2d10": [10, 10], d66: [6, 6] };
// D66 reads as tens and ones. The rest add up.
export const tableTotal = (die: string, dice: number[]) => (die === "d66" ? dice[0] * 10 + dice[1] : dice.reduce((sum, v) => sum + v, 0));

const whole = (v: unknown): v is number => Number.isInteger(v) && Math.abs(v as number) <= FURTHEST;

export function readRange(low: unknown, high: unknown): { low: number; high: number } | string {
  if (!whole(low) || !whole(high) || high <= low || high - low > MAX_STEPS) return `low and high must be whole numbers, at most ${MAX_STEPS} steps apart`;
  return { low, high };
}

// Merges changed step notes into the ones there are; an empty note is taken off.
export function mergeNotes(track: Track, changed: unknown): Record<string, string> | string {
  if (typeof changed !== "object" || changed === null || Array.isArray(changed)) return "notes must be an object of steps";
  const notes = { ...track.notes };
  for (const [step, text] of Object.entries(changed)) {
    const n = Number(step);
    if (String(n) !== step || !Number.isInteger(n) || n < track.low || n > track.high) return "Each note must be on a step of the track";
    if (typeof text !== "string" || text.trim().length > MAX_STEP_NOTE) return `A step's note must be at most ${MAX_STEP_NOTE} characters`;
    if (text.trim()) notes[step] = text.trim();
    else delete notes[step];
  }
  return notes;
}
