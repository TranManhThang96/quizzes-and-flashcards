import { describe, expect, it } from "vitest";
import { buildCommitItems } from "./candidates";

const candidates = [{ id: 1 }, { id: 2 }];

describe("buildCommitItems", () => {
  it("sends only include/force when the admin made no local edits", () => {
    expect(buildCommitItems(candidates, new Set([1]), new Set(), new Map())).toEqual([
      { candidate_id: 1, include: true, force: false },
      { candidate_id: 2, include: false, force: false },
    ]);
  });

  it("carries an unsaved edit so the footer save commits it", () => {
    const drafts = new Map([[2, { level: "hard" as const, content: { front: "sửa", back: "mới" } }]]);
    expect(buildCommitItems(candidates, new Set([1, 2]), new Set([2]), drafts)).toEqual([
      { candidate_id: 1, include: true, force: false },
      { candidate_id: 2, include: true, force: true, level: "hard", content: { front: "sửa", back: "mới" } },
    ]);
  });
});
