import { describe, expect, it } from "vitest";
import { removeOption, validateContent } from "./itemForm";

const base = {
  type: "mcq",
  prompt: "2 + 2?",
  options: ["3", "4", "5"],
  answer: "4",
  explanation: "",
};

describe("removeOption", () => {
  it("keeps a valid answer when another option is removed", () => {
    expect(removeOption(base.options, base.answer, 0)).toEqual({
      options: ["4", "5"],
      answer: "4",
    });
  });
  it("moves the answer to the first remaining option when the answer is removed", () => {
    expect(removeOption(base.options, base.answer, 1)).toEqual({
      options: ["3", "5"],
      answer: "3",
    });
  });
  it("drops the answer when only one option would remain", () => {
    expect(removeOption(["3", "4"], "4", 0)).toEqual({ options: ["4"], answer: "" });
  });
});

describe("validateContent", () => {
  it("accepts a well-formed question", () => {
    expect(validateContent("question", base)).toEqual({});
  });
  it("rejects an empty prompt, duplicate options and an answer outside options", () => {
    const errors = validateContent("question", {
      ...base,
      prompt: "  ",
      options: ["4", "4"],
      answer: "5",
    });
    expect(Object.keys(errors).sort()).toEqual(["answer", "options", "prompt"]);
  });
  it("rejects fewer than two options", () => {
    expect(validateContent("question", { ...base, options: ["4"], answer: "4" }).options).toBeTruthy();
  });
  it("requires word and meaning for vocab", () => {
    const errors = validateContent("vocab", { word: " ", part_of_speech: "", meaning: "", ipa: "", examples: [] });
    expect(Object.keys(errors).sort()).toEqual(["meaning", "part_of_speech", "word"]);
  });
  it("requires both flashcard sides", () => {
    expect(Object.keys(validateContent("flashcard", { front: "a", back: " " }))).toEqual(["back"]);
  });
});
