import { describe, expect, it } from "vitest";
import { buildUrl } from "./client";

describe("buildUrl", () => {
  it("skips null and undefined and encodes values", () => {
    expect(buildUrl("/api/x", { a: 1, b: null, c: undefined, d: "x y" })).toBe("/api/x?a=1&d=x+y");
    expect(buildUrl("/api/x")).toBe("/api/x");
    expect(buildUrl("/api/x", {})).toBe("/api/x");
  });
});
