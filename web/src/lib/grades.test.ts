import { describe, expect, it } from "vitest";
import { GRADE_OPTIONS, gradeForKey, gradeForQuestion, gradeLabel } from "./grades";

describe("grades", () => {
  it("maps keys 1-4 to again, hard, good, easy in that order", () => {
    expect(["1", "2", "3", "4"].map(gradeForKey)).toEqual(["again", "hard", "good", "easy"]);
  });

  it("ignores every other key", () => {
    expect(["0", "5", "a", "Enter", " "].map(gradeForKey)).toEqual([null, null, null, null, null]);
  });

  it("keeps one label and one key per grade", () => {
    expect(new Set(GRADE_OPTIONS.map((o) => o.key)).size).toBe(4);
    expect(GRADE_OPTIONS.map((o) => gradeLabel(o.grade))).toEqual(["Lại", "Khó", "Được", "Dễ"]);
  });

  it("grades a question good when right and again when wrong", () => {
    expect(gradeForQuestion(true)).toBe("good");
    expect(gradeForQuestion(false)).toBe("again");
  });
});
