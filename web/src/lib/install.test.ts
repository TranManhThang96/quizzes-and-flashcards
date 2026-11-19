import { describe, expect, it } from "vitest";
import { showInstallBanner } from "./install";

describe("showInstallBanner", () => {
  it("shows only while the browser offers an install and the user has not dismissed it", () => {
    expect(showInstallBanner(false, true)).toBe(true);
    expect(showInstallBanner(true, true)).toBe(false);
    expect(showInstallBanner(false, false)).toBe(false);
  });
});
