import { describe, expect, it } from "vitest";
import { progressOf, weekDays } from "./dashboard";

describe("progressOf", () => {
  it("is zero when there is nothing to do", () => {
    expect(progressOf({ due: 0, fresh: 0, done: 0 })).toEqual({ done: 0, total: 0, percent: 0 });
  });
  it("counts finished cards in the total", () => {
    expect(progressOf({ due: 5, fresh: 5, done: 10 })).toEqual({ done: 10, total: 20, percent: 50 });
  });
});

describe("weekDays", () => {
  it("returns seven days ending today", () => {
    const days = weekDays(new Date("2026-11-16T00:00:00Z"), { "2026-11-16": 3 });
    expect(days).toHaveLength(7);
    expect(days[6].date).toBe("2026-11-16");
    expect(days[6].active).toBe(true);
    expect(days[0].active).toBe(false);
  });
});
