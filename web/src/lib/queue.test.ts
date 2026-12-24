import { describe, expect, it } from "vitest";
import type { QueueCard } from "../api/types";
import { groupByTopic, orderForDisplay, summarizeQueue, summaryText } from "./queue";

function card(
  question_id: number,
  is_new: boolean,
  due_at: string | null,
  topic: [number, string] = [1, "Toán"],
): QueueCard {
  return {
    question_id,
    concept_id: 1,
    concept_title: "Khái niệm",
    topic_id: topic[0],
    topic_name: topic[1],
    format: "flashcard",
    mastery_level: 1,
    level: "easy",
    content: {},
    is_new,
    due_at,
    reason: "due",
  };
}

describe("queue display", () => {
  it("shows overdue cards oldest first and new cards last", () => {
    const cards = [
      card(1, true, null),
      card(2, false, "2026-11-03T08:00:00Z"),
      card(3, false, "2026-11-01T08:00:00Z"),
      card(4, true, null),
    ];
    expect(orderForDisplay(cards).map((c) => c.question_id)).toEqual([3, 2, 1, 4]);
  });

  it("does not reorder or mutate the input", () => {
    const cards = [card(1, true, null), card(2, false, "2026-11-01T08:00:00Z")];
    orderForDisplay(cards);
    expect(cards.map((c) => c.question_id)).toEqual([1, 2]);
  });

  it("counts due and new cards", () => {
    const cards = [card(1, true, null), card(2, false, "2026-11-01T08:00:00Z"), card(3, true, null)];
    expect(summarizeQueue(cards)).toEqual({ total: 3, due: 1, fresh: 2 });
  });

  it("words the summary for each mix", () => {
    expect(summaryText({ total: 0, due: 0, fresh: 0 })).toBe("Không còn thẻ nào hôm nay");
    expect(summaryText({ total: 3, due: 3, fresh: 0 })).toBe("3 đến hạn");
    expect(summaryText({ total: 2, due: 0, fresh: 2 })).toBe("2 thẻ mới");
    expect(summaryText({ total: 5, due: 2, fresh: 3 })).toBe("2 đến hạn · 3 thẻ mới");
  });
});

describe("queue grouping", () => {
  it("counts due and new cards per topic, biggest topic first", () => {
    const math: [number, string] = [1, "Toán"];
    const english: [number, string] = [2, "Tiếng Anh"];
    const cards = [
      card(1, true, null, math),
      card(2, false, "2026-11-01T08:00:00Z", english),
      card(3, false, "2026-11-02T08:00:00Z", english),
      card(4, true, null, english),
    ];
    expect(groupByTopic(cards)).toEqual([
      { topic_id: 2, topic_name: "Tiếng Anh", due: 2, fresh: 1 },
      { topic_id: 1, topic_name: "Toán", due: 0, fresh: 1 },
    ]);
  });

  it("breaks ties by topic name and returns nothing for an empty queue", () => {
    const a: [number, string] = [5, "Đầu tư"];
    const b: [number, string] = [6, "Toán"];
    expect(groupByTopic([card(1, true, null, b), card(2, true, null, a)]).map((g) => g.topic_name)).toEqual([
      "Đầu tư",
      "Toán",
    ]);
    expect(groupByTopic([])).toEqual([]);
  });
});
