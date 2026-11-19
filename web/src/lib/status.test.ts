import { describe, expect, it } from "vitest";
import { kindLabel, levelBadge, statusBadge } from "./status";

describe("statusBadge", () => {
  it("maps item statuses to tones", () => {
    expect(statusBadge("draft").tone).toBe("warn");
    expect(statusBadge("published").tone).toBe("ok");
    expect(statusBadge("archived").tone).toBe("muted");
  });
  it("maps levels", () => {
    expect(levelBadge("expert").label).toBe("expert");
  });
  it("maps kinds", () => {
    expect(kindLabel("question")).toBe("Trắc nghiệm");
  });
});
