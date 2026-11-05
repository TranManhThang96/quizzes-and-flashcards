import { describe, expect, it } from "vitest";
import { duplicateKeys, rowsAreValid, shortagesFromPreview, totalsOf } from "./examBuilder";

describe("exam builder totals", () => {
  const rows = [
    { topic_id: 1, level: "easy" as const, count: 5 },
    { topic_id: 1, level: "hard" as const, count: 3 },
    { topic_id: 2, level: "easy" as const, count: 2 },
  ];

  it("totals by level and by topic as rows change", () => {
    expect(totalsOf(rows)).toEqual({
      total: 10,
      byLevel: { easy: 7, medium: 0, hard: 3, expert: 0 },
      byTopic: { 1: 8, 2: 2 },
    });
  });

  it("treats blank or negative counts as zero", () => {
    expect(totalsOf([{ topic_id: 1, level: "easy", count: Number.NaN }]).total).toBe(0);
    expect(totalsOf([{ topic_id: 1, level: "easy", count: -4 }]).total).toBe(0);
  });

  it("flags a repeated topic and level pair", () => {
    expect(duplicateKeys([...rows, { topic_id: 1, level: "easy", count: 1 }])).toEqual(["1:easy"]);
    expect(rowsAreValid(rows)).toBe(true);
    expect(rowsAreValid([...rows, { topic_id: 1, level: "easy", count: 1 }])).toBe(false);
  });

  it("rejects empty, zero and over-limit counts like the API does", () => {
    expect(rowsAreValid([])).toBe(false);
    expect(rowsAreValid([{ topic_id: 1, level: "easy", count: 0 }])).toBe(false);
    expect(rowsAreValid([{ topic_id: 1, level: "easy", count: 201 }])).toBe(false);
  });

  it("caps the number of rows at 50, like the API", () => {
    const fifty = Array.from({ length: 50 }, (_, index) => ({
      topic_id: index + 1,
      level: "easy" as const,
      count: 1,
    }));

    expect(rowsAreValid(fifty)).toBe(true);
    expect(rowsAreValid([...fifty, { topic_id: 51, level: "easy", count: 1 }])).toBe(false);
  });

  it("does not call two untouched rows a duplicate", () => {
    expect(
      duplicateKeys([
        { topic_id: 0, level: "easy", count: 1 },
        { topic_id: 0, level: "easy", count: 1 },
      ]),
    ).toEqual([]);
  });

  it("reports how many questions each short line is missing", () => {
    const lines = [
      { topic_id: 1, level: "easy", requested: 3, available: 1, selected_ids: [9] },
      { topic_id: 2, level: "hard", requested: 2, available: 2, selected_ids: [4, 5] },
    ];
    expect(shortagesFromPreview(lines)).toEqual([{ topic_id: 1, level: "easy", missing: 2 }]);
  });
});
