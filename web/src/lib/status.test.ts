import { describe, expect, it } from "vitest";
import { formatLabel, levelBadge, statusBadge } from "./status";

describe("badges", () => {
  it("maps statuses and levels", () => {
    expect(statusBadge("draft").tone).toBe("warn");
    expect(statusBadge("published").tone).toBe("ok");
    expect(levelBadge("expert").label).toBe("expert");
  });
  it("labels every format", () => {
    expect(["flashcard", "vocab", "mcq", "true_false", "short_answer", "scenario"].map(formatLabel)).toEqual([
      "Flashcard", "Từ vựng", "Trắc nghiệm", "Đúng / Sai", "Tự luận", "Tình huống",
    ]);
  });
});
