import { describe, expect, it } from "vitest";
import { parseCount, parseWhole } from "./numbers";

describe("parseWhole", () => {
  it("accepts non-negative integers", () => {
    expect(["0", "5", " 7 "].map(parseWhole)).toEqual([0, 5, 7]);
  });

  it("rejects empty, fractional, negative and non-numeric input", () => {
    expect(["", "   ", "5.5", "-1", "12abc", "abc"].map(parseWhole)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});

describe("parseCount", () => {
  it("accepts integers up to the cap", () => {
    expect([parseCount("0", 200), parseCount("200", 200)]).toEqual([0, 200]);
  });

  it("rejects values above the cap", () => {
    expect(parseCount("201", 200)).toBeNull();
  });

  it("rejects the same malformed input as parseWhole", () => {
    expect(parseCount("", 200)).toBeNull();
    expect(parseCount("12abc", 200)).toBeNull();
  });
});
