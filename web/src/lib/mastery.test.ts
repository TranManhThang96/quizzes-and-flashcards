import { describe, expect, it } from "vitest";
import { MASTERY_LEVELS, masteryLabel } from "./mastery";

describe("mastery", () => {
  it("offers levels 1..4 with Vietnamese labels", () => {
    expect(MASTERY_LEVELS).toEqual([1, 2, 3, 4]);
    expect(MASTERY_LEVELS.map(masteryLabel)).toEqual([
      "1 · Nhận biết", "2 · Nhớ lại", "3 · Hiểu bản chất", "4 · Vận dụng",
    ]);
  });
});
