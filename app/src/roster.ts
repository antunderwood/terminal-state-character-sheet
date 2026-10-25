// Roster summary values, worked out from a sheet's JSON (the field names and
// damage track toggle keys written by the sheet's collect()). They are stored
// in summary columns on the character record (migration 0003) and rewritten in
// the same statement as every save, so the Roster never parses sheets.

export type Summary = {
  name: string | null;
  concept: string | null;
  profession: string | null;
  humanityType: string | null;
  socialStatus: string | null;
  health: number | null;
  resolve: number | null;
  firewall: number | null;
  rep: number | null;
  cred: string | null;
};

// Numbers count as their text (a hand-made file may hold 5 rather than "5"); blank is null.
const text = (value: unknown): string | null => {
  const s = typeof value === "number" ? String(value) : value;
  return typeof s === "string" && s !== "" ? s : null;
};

// The first run of digits, like the sheet's own num(); null for a blank field.
function digits(value: unknown): number | null {
  const match = text(value)?.match(/\d+/);
  return match ? Number(match[0]) : null;
}

// Maximum minus ticked damage boxes. Boxes at or beyond the maximum are greyed
// out in the sheet, so ticks there do not count.
function remaining(sheet: Record<string, unknown>, max: string, ticks: string): number | null {
  const total = digits(sheet[max]);
  if (total === null) return null;
  let ticked = 0;
  for (let i = 0; i < Math.min(total, 10); i++) if (sheet[ticks + i] === true) ticked++;
  return total - ticked;
}

export function summarise(sheet: Record<string, unknown>): Summary {
  return {
    name: text(sheet.name),
    concept: text(sheet.co),
    profession: text(sheet.pr),
    humanityType: text(sheet.ht),
    socialStatus: text(sheet.ss),
    health: remaining(sheet, "hp", "hpt"),
    resolve: remaining(sheet, "rs", "rst"),
    firewall: remaining(sheet, "fw", "fwt"),
    rep: digits(sheet.rep),
    cred: text(sheet.cred),
  };
}
