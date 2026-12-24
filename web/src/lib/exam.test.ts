import { describe, expect, it } from "vitest";
import type { AttemptItem } from "../api/types";
import { answeredCount, countCorrect, firstUnanswered, formatResult, formatScore, onlyWrong, resultCounts } from "./exam";

function item(question_id: number, saved: string | null, correct: boolean | null = null): AttemptItem {
  return {
    question_id,
    position: question_id,
    topic_id: 1,
    level: "easy",
    question_type: "mcq",
    prompt: "?",
    options: ["a", "b"],
    saved_answer: saved,
    correct,
    answer: null,
    explanation: null,
  };
}

describe("exam helpers", () => {
  it("formats the score and handles a missing score", () => {
    expect(formatScore(80)).toBe("80/100 điểm");
    expect(formatScore(0)).toBe("0/100 điểm");
    expect(formatScore(null)).toBe("Chưa có điểm");
  });

  it("summarises a graded attempt", () => {
    const items = [item(1, "a", true), item(2, "b", false), item(3, null, false), item(4, "a", true)];
    expect(countCorrect(items)).toBe(2);
    expect(formatResult(items, 50)).toBe("2/4 câu đúng · 50/100 điểm");
  });

  it("counts answers the server has not echoed yet", () => {
    const items = [item(1, "a"), item(2, null), item(3, null)];
    expect(answeredCount(items, {})).toBe(1);
    expect(answeredCount(items, { 2: "b" })).toBe(2);
  });

  it("resumes at the first unanswered question, or the start when all are answered", () => {
    const items = [item(1, "a"), item(2, null), item(3, null)];
    expect(firstUnanswered(items, {})).toBe(1);
    expect(firstUnanswered(items, { 2: "b" })).toBe(2);
    expect(firstUnanswered(items, { 2: "b", 3: "a" })).toBe(0);
  });

  it("splits a graded attempt into right, wrong and blank", () => {
    const items = [item(1, "a", true), item(2, "b", false), item(3, null, false), item(4, null, true)];
    expect(resultCounts(items)).toEqual({ correct: 2, wrong: 1, blank: 1 });
  });

  it("filters to the questions that were not correct", () => {
    const items = [item(1, "a", true), item(2, "b", false), item(3, null, false)];
    expect(onlyWrong(items).map((entry) => entry.question_id)).toEqual([2, 3]);
  });
});
