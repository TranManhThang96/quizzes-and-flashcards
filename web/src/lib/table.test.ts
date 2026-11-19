import { describe, expect, it } from "vitest";
import { pageSlice, selectAllVisible, sortRows, toggleSelected } from "./table";

const rows = [{ id: 1, n: 3 }, { id: 2, n: 1 }, { id: 3, n: 2 }];

describe("table helpers", () => {
  it("sorts without mutating", () => {
    const sorted = sortRows(rows, (r) => r.n, "asc");
    expect(sorted.map((r) => r.n)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.n)).toEqual([3, 1, 2]);
  });
  it("toggles one id", () => {
    const next = toggleSelected(new Set([1]), 2, true);
    expect([...next]).toEqual([1, 2]);
    expect([...toggleSelected(next, 1, false)]).toEqual([2]);
  });
  it("selects every visible row", () => {
    expect([...selectAllVisible(rows, new Set([9]), true)]).toEqual([9, 1, 2, 3]);
    expect([...selectAllVisible(rows, new Set([9, 1]), false)]).toEqual([9]);
  });
  it("slices pages and clamps the last page", () => {
    expect(pageSlice(rows, 1, 2).map((r) => r.id)).toEqual([3]);
    expect(pageSlice(rows, 9, 2).map((r) => r.id)).toEqual([]);
  });
});
