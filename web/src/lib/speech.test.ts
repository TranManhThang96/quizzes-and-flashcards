import { describe, expect, it } from "vitest";
import { pickEnglishVoice } from "./speech";

const voice = (lang: string, name: string, isDefault = false) => ({ lang, name, default: isDefault });

describe("pickEnglishVoice", () => {
  it("returns null when the device has no English voice, so the button is hidden", () => {
    expect(pickEnglishVoice([voice("vi-VN", "Linh"), voice("fr-FR", "Amelie")])).toBeNull();
    expect(pickEnglishVoice([])).toBeNull();
  });

  it("prefers en-US over other English voices", () => {
    const picked = pickEnglishVoice([voice("en-GB", "Daniel", true), voice("en-US", "Samantha")]);
    expect(picked?.name).toBe("Samantha");
  });

  it("accepts the Android underscore form en_US", () => {
    expect(pickEnglishVoice([voice("en_US", "Google US")])?.name).toBe("Google US");
  });

  it("falls back to another English voice when there is no en-US", () => {
    expect(pickEnglishVoice([voice("vi-VN", "Linh"), voice("en-AU", "Karen")])?.name).toBe("Karen");
  });
});
