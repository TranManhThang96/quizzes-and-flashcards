import type { PreviewLine } from "../api/types";
import type { Level } from "./levels";

export interface BuildRow {
  topic_id: number;
  level: Level;
  count: number;
}

export interface Totals {
  total: number;
  byLevel: Record<Level, number>;
  byTopic: Record<number, number>;
}

export function totalsOf(rows: readonly BuildRow[]): Totals {
  const byLevel: Record<Level, number> = { easy: 0, medium: 0, hard: 0, expert: 0 };
  const byTopic: Record<number, number> = {};
  let total = 0;
  for (const row of rows) {
    const count = Number.isFinite(row.count) ? Math.max(0, Math.trunc(row.count)) : 0;
    total += count;
    byLevel[row.level] += count;
    byTopic[row.topic_id] = (byTopic[row.topic_id] ?? 0) + count;
  }
  return { total, byLevel, byTopic };
}

/** Rows that repeat a (topic, level) pair; the API rejects those with 422. */
export function duplicateKeys(rows: readonly BuildRow[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const row of rows) {
    // An untouched row (topic still "") is not a duplicate of another blank row.
    if (Number(row.topic_id) === 0) continue;
    const key = `${row.topic_id}:${row.level}`;
    if (seen.has(key)) dup.add(key);
    seen.add(key);
  }
  return [...dup];
}

export function rowsAreValid(rows: readonly BuildRow[]): boolean {
  return (
    rows.length > 0 &&
    rows.length <= 50 &&
    rows.every((row) => Number.isInteger(row.count) && row.count >= 1 && row.count <= 200) &&
    duplicateKeys(rows).length === 0
  );
}

export interface LineShortage {
  topic_id: number;
  level: string;
  missing: number;
}

/** Shortage per preview line, computed from `requested - available`. */
export function shortagesFromPreview(lines: readonly PreviewLine[]): LineShortage[] {
  return lines
    .filter((line) => line.available < line.requested)
    .map((line) => ({
      topic_id: line.topic_id,
      level: line.level,
      missing: line.requested - line.available,
    }));
}
