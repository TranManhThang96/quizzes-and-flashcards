import { describe, expect, it } from "vitest";
import { summarizeSession } from "./studySummary";

describe("summarizeSession", () => {
  it("handles an empty session", () => {
    expect(summarizeSession([], 0)).toEqual({
      total: 0, correct: 0, accuracy: 0,
      counts: { again: 0, hard: 0, good: 0, easy: 0 }, seconds: 0,
    });
  });
  it("counts good and easy as correct", () => {
    const out = summarizeSession(["good", "easy", "again", "hard"], 90);
    expect(out.correct).toBe(2);
    expect(out.accuracy).toBe(0.5);
    expect(out.seconds).toBe(90);
  });
});
