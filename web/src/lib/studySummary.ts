import type { Grade } from "../api/types";

export interface SessionTotals {
  total: number;
  correct: number;
  accuracy: number;
  counts: Record<Grade, number>;
  seconds: number;
}

/** One session's grade distribution. Questions only ever send again/good. */
export function summarizeSession(
  grades: readonly Grade[],
  elapsedSeconds: number,
): SessionTotals {
  const counts: Record<Grade, number> = {
    again: 0,
    hard: 0,
    good: 0,
    easy: 0,
  };
  for (const grade of grades) counts[grade] += 1;
  const total = grades.length;
  const correct = counts.good + counts.easy;
  return {
    total,
    correct,
    accuracy: total === 0 ? 0 : correct / total,
    counts,
    seconds: elapsedSeconds,
  };
}

/** `mm:ss` for a session length in seconds. */
export function clock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}
