import { describe, expect, it } from "vitest";
import {
  FORMATS,
  defaultMastery,
  emptyContent,
  legacyFormat,
  removeOption,
  validateContent,
} from "./questionForm";

const mcq = { prompt: "2 + 2?", options: ["3", "4", "5"], answer: "4", explanation: "" };

describe("formats", () => {
  it("lists the six formats in spec order with default mastery", () => {
    expect(FORMATS).toEqual(["flashcard", "vocab", "mcq", "true_false", "short_answer", "scenario"]);
    expect(FORMATS.map(defaultMastery)).toEqual([1, 1, 2, 2, 3, 4]);
  });
  it("builds an empty valid shape per format", () => {
    expect(Object.keys(emptyContent("flashcard"))).toEqual(["front", "back"]);
    expect(emptyContent("short_answer")).toMatchObject({ key_points: [""], explanation: "" });
    expect(emptyContent("scenario")).toMatchObject({ tradeoffs: [], key_points: [""] });
  });
  it("maps legacy kinds and content.type to a format", () => {
    expect(legacyFormat("flashcard", {})).toBe("flashcard");
    expect(legacyFormat("vocab", {})).toBe("vocab");
    expect(legacyFormat("question", { type: "true_false" })).toBe("true_false");
    expect(legacyFormat("question", { type: "mcq" })).toBe("mcq");
  });
});

describe("removeOption", () => {
  it("keeps a valid answer when another option is removed", () => {
    expect(removeOption(mcq.options, mcq.answer, 0)).toEqual({ options: ["4", "5"], answer: "4" });
  });
  it("moves the answer to the first survivor when the answer is removed", () => {
    expect(removeOption(mcq.options, mcq.answer, 1)).toEqual({ options: ["3", "5"], answer: "3" });
  });
  it("clears the answer when fewer than two options remain", () => {
    expect(removeOption(["3", "4"], "4", 0)).toEqual({ options: ["4"], answer: "" });
  });
});

describe("validateContent", () => {
  it("accepts well-formed content of every format", () => {
    expect(validateContent("flashcard", { front: "a", back: "b" })).toEqual({});
    expect(validateContent("vocab", { word: "w", part_of_speech: "n", meaning: "m", ipa: "", examples: [] })).toEqual({});
    expect(validateContent("mcq", mcq)).toEqual({});
    expect(validateContent("true_false", { prompt: "p", options: ["Đúng", "Sai"], answer: "Đúng", explanation: "" })).toEqual({});
    expect(validateContent("short_answer", { prompt: "p", reference_answer: "a", key_points: ["ý"], explanation: "" })).toEqual({});
    expect(validateContent("scenario", { situation: "s", prompt: "p", reference_answer: "a", key_points: ["ý"], tradeoffs: [], explanation: "" })).toEqual({});
  });
  it("rejects empty prompts, duplicate options and an answer outside options", () => {
    expect(Object.keys(validateContent("mcq", { ...mcq, prompt: " ", options: ["4", "4"], answer: "5" })).sort()).toEqual(
      ["answer", "options", "prompt"],
    );
  });
  it("requires exactly two options for true/false and still allows up to eight for mcq", () => {
    expect(validateContent("true_false", { prompt: "p", options: ["a", "b", "c"], answer: "a" }).options).toBeTruthy();
    expect(validateContent("mcq", { ...mcq, options: ["a", "b", "c"], answer: "a" })).toEqual({});
    expect(validateContent("mcq", { ...mcq, options: ["a"], answer: "a" }).options).toBeTruthy();
  });
  it("requires 1..10 non-blank key points of at most 500 chars", () => {
    expect(validateContent("short_answer", { prompt: "p", reference_answer: "a", key_points: [], explanation: "" }).key_points).toBeTruthy();
    expect(validateContent("short_answer", { prompt: "p", reference_answer: "a", key_points: ["  "], explanation: "" }).key_points).toBeTruthy();
    expect(validateContent("short_answer", { prompt: "p", reference_answer: "a", key_points: ["x".repeat(501)], explanation: "" }).key_points).toBeTruthy();
    expect(validateContent("short_answer", { prompt: "p", reference_answer: "a", key_points: Array.from({ length: 11 }, (_, i) => `ý ${i}`), explanation: "" }).key_points).toBeTruthy();
  });
  it("requires situation for scenario and limits tradeoffs to ten", () => {
    const base = { prompt: "p", reference_answer: "a", key_points: ["ý"], tradeoffs: [], explanation: "" };
    expect(validateContent("scenario", { ...base, situation: " " }).situation).toBeTruthy();
    expect(validateContent("scenario", { ...base, situation: "s", tradeoffs: Array.from({ length: 11 }, (_, i) => `đ ${i}`) }).tradeoffs).toBeTruthy();
  });
  it("requires word, part of speech and meaning for vocab; front and back for flashcard", () => {
    expect(Object.keys(validateContent("vocab", { word: " ", part_of_speech: "", meaning: "", ipa: "", examples: [] })).sort()).toEqual(
      ["meaning", "part_of_speech", "word"],
    );
    expect(Object.keys(validateContent("flashcard", { front: "a", back: " " }))).toEqual(["back"]);
  });
});
