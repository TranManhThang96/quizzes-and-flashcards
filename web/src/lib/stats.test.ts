import { describe, expect, it } from "vitest";
import { accuracyLine, fillDays, heatmapWeeks } from "./stats";

const point = (date: string, reviews = 1) => ({ date, reviews, correct: reviews });

describe("fillDays", () => {
  it("fills gaps with zeros", () => {
    const out = fillDays([point("2026-11-15")], 3, new Date("2026-11-16T00:00:00Z"));
    expect(out.map((d) => d.date)).toEqual(["2026-11-14", "2026-11-15", "2026-11-16"]);
    expect(out[0].reviews).toBe(0);
  });
});

describe("heatmapWeeks", () => {
  it("groups days into weeks of seven", () => {
    const days = Array.from({ length: 14 }, (_, i) => point(`2026-11-${String(i + 1).padStart(2, "0")}`));
    const weeks = heatmapWeeks(days);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks.length).toBe(2);
  });
});

describe("accuracyLine", () => {
  it("leaves days without reviews at zero", () => {
    const days = [
      { date: "2026-11-14", reviews: 0, correct: 0 },
      { date: "2026-11-15", reviews: 4, correct: 3 },
    ];
    expect(accuracyLine(days)).toEqual([0, 75]);
  });
});
