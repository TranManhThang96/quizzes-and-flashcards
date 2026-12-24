import { describe, expect, it } from "vitest";
import { questionSummary, questionTitle } from "./questionText";

const mcq = { format: "mcq", content: { prompt: "2 + 2 bằng mấy?", options: ["3", "4"], answer: "4", explanation: "Bốn" } };
const flash = { format: "flashcard", content: { front: "Thủ đô Pháp", back: "Paris" } };
const vocab = { format: "vocab", content: { word: "resilient", part_of_speech: "adjective", meaning: "kiên cường" } };
const open = { format: "short_answer", content: { prompt: "Vì sao?", key_points: ["a", "b"], reference_answer: "r" } };
const scenario = { format: "scenario", content: { situation: "s", prompt: "Làm gì?", key_points: ["a"], tradeoffs: ["x"], reference_answer: "r" } };

describe("questionTitle", () => {
  it("uses prompt, front or word + part of speech by format", () => {
    expect(questionTitle(mcq)).toBe("2 + 2 bằng mấy?");
    expect(questionTitle(flash)).toBe("Thủ đô Pháp");
    expect(questionTitle(vocab)).toBe("resilient (adjective)");
    expect(questionTitle(open)).toBe("Vì sao?");
    expect(questionTitle(scenario)).toBe("Làm gì?");
  });
});

describe("questionSummary", () => {
  it("summarises options/answer, meaning, ref answer or back", () => {
    expect(questionSummary(mcq)).toBe("2 lựa chọn · đáp án: 4");
    expect(questionSummary(flash)).toBe("Paris");
    expect(questionSummary(vocab)).toBe("kiên cường");
    expect(questionSummary(open)).toBe("2 ý · đáp án tham chiếu: r");
    expect(questionSummary(scenario)).toBe("1 ý · 1 đánh đổi");
  });
});
