import { describe, expect, it } from "vitest";
import { CONFIDENCE_OPTIONS, confidenceForKey } from "./confidence";
import { GRADE_OPTIONS } from "./grades";

describe("confidence", () => {
  it("maps a/s/d/f to 1-4 whatever the letter case", () => {
    expect(["a", "s", "d", "f"].map(confidenceForKey)).toEqual([1, 2, 3, 4]);
    expect(["A", "S", "D", "F"].map(confidenceForKey)).toEqual([1, 2, 3, 4]);
  });

  it("ignores the grade keys and every other key", () => {
    const others = ["1", "2", "3", "4", "0", "Enter", " ", "ArrowRight", "ab", ""];
    expect(others.map(confidenceForKey)).toEqual(others.map(() => null));
  });

  it("never reuses a grade key, so one key press means one thing", () => {
    const gradeKeys = new Set(GRADE_OPTIONS.map((option) => option.key as string));
    for (const option of CONFIDENCE_OPTIONS) expect(gradeKeys.has(option.key)).toBe(false);
  });

  it("lists the four levels from least to most sure with the spec labels", () => {
    expect(CONFIDENCE_OPTIONS.map((option) => [option.value, option.label])).toEqual([
      [1, "Không biết"],
      [2, "Đoán"],
      [3, "Khá chắc chắn"],
      [4, "Hoàn toàn chắc chắn"],
    ]);
  });
});
