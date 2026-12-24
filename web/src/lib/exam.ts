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
  return local[item.question_id] ?? item.saved_answer ?? null;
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

/** Right, wrong and skipped questions, counted once each. */
export function resultCounts(items: readonly AttemptItem[]): {
  correct: number;
  wrong: number;
  blank: number;
} {
  let correct = 0;
  let wrong = 0;
  let blank = 0;
  for (const item of items) {
    if (item.correct === true) correct += 1;
    else if (item.saved_answer === null) blank += 1;
    else wrong += 1;
  }
  return { correct, wrong, blank };
}

export function onlyWrong(items: readonly AttemptItem[]): AttemptItem[] {
  return items.filter((item) => item.correct !== true);
}
