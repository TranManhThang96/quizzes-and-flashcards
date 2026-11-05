import type { AttemptItem } from "../api/types";

export function countCorrect(items: readonly AttemptItem[]): number {
  return items.filter((item) => item.correct === true).length;
}

/** `score` is a 0-100 integer from the server. */
export function formatScore(score: number | null | undefined): string {
  if (score === null || score === undefined) return "Chưa có điểm";
  return `${score}/100 điểm`;
}

export function formatResult(items: readonly AttemptItem[], score: number | null): string {
  return `${countCorrect(items)}/${items.length} câu đúng · ${formatScore(score)}`;
}

function savedOrLocal(item: AttemptItem, local: Readonly<Record<number, string>>): string | null {
  return local[item.item_id] ?? item.saved_answer ?? null;
}

/** How many questions have an answer, counting answers not yet echoed by the server. */
export function answeredCount(
  items: readonly AttemptItem[],
  local: Readonly<Record<number, string>>,
): number {
  return items.filter((item) => savedOrLocal(item, local) !== null).length;
}

/** Index to resume at: the first unanswered question, or 0 when all are answered. */
export function firstUnanswered(
  items: readonly AttemptItem[],
  local: Readonly<Record<number, string>>,
): number {
  const index = items.findIndex((item) => savedOrLocal(item, local) === null);
  return index === -1 ? 0 : index;
}
