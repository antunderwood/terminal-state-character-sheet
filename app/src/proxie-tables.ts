// The PROXIE Alpha v2 tables. This repository is public and the tables are the publisher's text, so for now each
// result names its number and page instead of its words.
export type Twist = { name: string; text: string };

const twists = (table: string): Twist[] =>
  Array.from({ length: 10 }, (_, i) => ({ name: `${table} twist ${i + 1}`, text: `Read result ${i + 1} on the ${table} Twists table, PROXIE p.10.` }));

// D10 (p.10).
export const TWISTS: Record<"surveillance" | "survival", readonly Twist[]> = { surveillance: twists("Surveillance"), survival: twists("Survival") };

// D66: the first die picks the row, the second the column (pp.7 and 8).
const d66 = (name: string) => Array.from({ length: 6 }, (_, row) => Array.from({ length: 6 }, (_, column) => `${name} ${row + 1}${column + 1}`));
export const ACTIONS: readonly (readonly string[])[] = d66("Action");
export const SUBJECTS: readonly (readonly string[])[] = d66("Subject");
