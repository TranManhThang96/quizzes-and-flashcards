import { describe, expect, it } from "vitest";
import { filterCommands } from "./command";

const commands = [
  { id: "a", label: "Tạo nguồn mới", group: "Hành động", run: () => {} },
  { id: "b", label: "Mở duyệt nháp", group: "Điều hướng", run: () => {} },
  { id: "c", label: "Quản lý tài khoản", group: "Điều hướng", run: () => {} },
];

describe("filterCommands", () => {
  it("returns everything for an empty query", () => {
    expect(filterCommands(commands, "  ")).toHaveLength(3);
  });
  it("matches case-insensitively and ignores accents", () => {
    expect(filterCommands(commands, "duyet").map((c) => c.id)).toEqual(["b"]);
    expect(filterCommands(commands, "TAI KHOAN").map((c) => c.id)).toEqual(["c"]);
  });
  it("ranks prefix matches first", () => {
    expect(filterCommands(commands, "o").map((c) => c.id)[0]).toBe("b");
  });
});
