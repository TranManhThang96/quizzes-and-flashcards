/** Parses a whole, non-negative number; anything else is `null`. */
export function parseWhole(raw: string): number | null {
  if (raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : null;
}

/** Parses a whole number in 0..max; anything else is `null`. */
export function parseCount(raw: string, max: number): number | null {
  const value = parseWhole(raw);
  return value !== null && value <= max ? value : null;
}
