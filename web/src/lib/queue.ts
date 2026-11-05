import type { QueueCard } from "../api/types";

/** Due cards first (oldest due date first), new cards after, input order kept otherwise. */
export function orderForDisplay(cards: readonly QueueCard[]): QueueCard[] {
  const dueTime = (card: QueueCard): number => {
    const parsed = card.due_at ? Date.parse(card.due_at) : Number.NaN;
    // A due card without a timestamp sorts last instead of producing NaN.
    return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
  };
  const due = cards.filter((card) => !card.is_new).sort((a, b) => dueTime(a) - dueTime(b));
  const fresh = cards.filter((card) => card.is_new);
  return [...due, ...fresh];
}

export interface QueueSummary {
  total: number;
  due: number;
  fresh: number;
}

export function summarizeQueue(cards: readonly QueueCard[]): QueueSummary {
  const fresh = cards.filter((card) => card.is_new).length;
  return { total: cards.length, due: cards.length - fresh, fresh };
}

export function summaryText(summary: QueueSummary): string {
  if (summary.total === 0) return "Không còn thẻ nào hôm nay";
  const parts: string[] = [];
  if (summary.due > 0) parts.push(`${summary.due} đến hạn`);
  if (summary.fresh > 0) parts.push(`${summary.fresh} thẻ mới`);
  return parts.join(" · ");
}

export interface TopicGroup {
  topic_id: number;
  topic_name: string;
  due: number;
  fresh: number;
}

/** Per-topic counts, biggest first, ties by name. Used by the Today screen. */
export function groupByTopic(cards: readonly QueueCard[]): TopicGroup[] {
  const groups = new Map<number, TopicGroup>();
  for (const card of cards) {
    const group = groups.get(card.topic_id) ?? {
      topic_id: card.topic_id,
      topic_name: card.topic_name,
      due: 0,
      fresh: 0,
    };
    if (card.is_new) group.fresh += 1;
    else group.due += 1;
    groups.set(card.topic_id, group);
  }
  return [...groups.values()].sort(
    (a, b) => b.due + b.fresh - (a.due + a.fresh) || a.topic_name.localeCompare(b.topic_name, "vi"),
  );
}
