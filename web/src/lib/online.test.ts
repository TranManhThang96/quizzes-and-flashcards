import { describe, expect, it } from "vitest";
import { bannerState, bannerText } from "./online";

describe("offline banner", () => {
  it("is hidden when online and the API answers", () => {
    expect(bannerState(true, false)).toBe("none");
    expect(bannerText("none")).toBeNull();
  });

  it("says offline whenever the device is offline, whatever the API did", () => {
    expect(bannerState(false, false)).toBe("offline");
    expect(bannerState(false, true)).toBe("offline");
  });

  it("separates a reachable network from an unreachable server", () => {
    expect(bannerState(true, true)).toBe("unreachable");
    expect(bannerText("offline")).not.toBe(bannerText("unreachable"));
  });
});
