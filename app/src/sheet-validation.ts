// Shape check for a sheet coming in through an import or a save. The sheet's own
// collect() writes strings and booleans for fields, plus _v (schema version, a positive
// integer), _sketch (a data URL string), _ov (hand-edited field keys) and _b (builder
// state, a plain object). Numbers are tolerated as field values (summarise() turns them
// into text). Anything else is refused, so the Roster and the sheet never meet odd types.

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Returns a message naming the first problem, or null when the sheet is acceptable.
export function sheetProblem(sheet: unknown): string | null {
  if (!isPlainObject(sheet)) return "sheet must be an object";
  for (const [key, value] of Object.entries(sheet)) {
    if (key === "_ov") {
      if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) return "_ov must be a list of strings";
    } else if (key === "_b") {
      if (!isPlainObject(value)) return "_b must be an object";
    } else if (key === "_sketch") {
      if (typeof value !== "string") return "_sketch must be text";
    } else if (key === "_v") {
      if (!Number.isInteger(value) || (value as number) < 1) return "_v must be a positive integer";
    } else if (typeof value !== "string" && typeof value !== "boolean" && typeof value !== "number") {
      return `${key} must be text, a number or true or false`;
    }
  }
  return null;
}
