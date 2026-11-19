import { describe, expect, it } from "vitest";
import type { AdminItem } from "../api/types";
import { itemSummary, itemTitle } from "./itemText";

type Item = Pick<AdminItem, "kind" | "content">;

const question = {
  kind: "question",
  content: {
    type: "mcq",
    prompt: "2 + 2 bằng mấy?",
    options: ["3", "4"],
    answer: "4",
    explanation: "Bốn",
  },
} satisfies Item;

const vocab = {
  kind: "vocab",
  content: {
    word: "resilient",
    part_of_speech: "adjective",
    meaning: "kiên cường",
    ipa: "/rɪˈzɪliənt/",
    examples: [],
  },
} satisfies Item;

const flashcard = {
  kind: "flashcard",
  content: { front: "Thủ đô Pháp", back: "Paris" },
} satisfies Item;

describe("itemTitle", () => {
  it("uses the prompt for questions", () => {
    expect(itemTitle(question)).toBe("2 + 2 bằng mấy?");
  });
  it("combines word and part of speech for vocab", () => {
    expect(itemTitle(vocab)).toBe("resilient (adjective)");
  });
  it("uses the front for flashcards", () => {
    expect(itemTitle(flashcard)).toBe("Thủ đô Pháp");
  });
});

describe("itemSummary", () => {
  it("summarises options and answer for questions", () => {
    expect(itemSummary(question)).toBe("2 lựa chọn · đáp án: 4");
  });
  it("uses the meaning for vocab", () => {
    expect(itemSummary(vocab)).toBe("kiên cường");
  });
  it("uses the back for flashcards", () => {
    expect(itemSummary(flashcard)).toBe("Paris");
  });
});
