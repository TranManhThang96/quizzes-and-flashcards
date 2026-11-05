import { describe, expect, it } from "vitest";
import { detailMessage, isRetryable, kindForStatus, messageFor, shortagesOf, toApiError } from "./errors";

describe("api error mapping", () => {
  it("maps statuses to kinds", () => {
    expect(
      [0, 401, 403, 404, 409, 413, 422, 429, 500, 503, 418].map(kindForStatus),
    ).toEqual([
      "network",
      "unauthorized",
      "forbidden",
      "not_found",
      "conflict",
      "too_large",
      "invalid",
      "rate_limited",
      "server",
      "server",
      "unknown",
    ]);
  });

  it("reads a plain string detail", () => {
    const error = toApiError(409, { detail: "Attempt already submitted" });
    expect(error.kind).toBe("conflict");
    expect(error.message).toBe("Attempt already submitted");
  });

  it("flattens FastAPI validation errors", () => {
    const detail = [
      { loc: ["body", "username"], msg: "String should have at least 3 characters" },
      { loc: ["body", "password"], msg: "Field required" },
    ];
    expect(detailMessage(detail)).toBe(
      "username: String should have at least 3 characters; password: Field required",
    );
  });

  it("flattens the item content error shape", () => {
    const detail = {
      message: "Invalid content",
      errors: [{ loc: ["answer"], msg: "answer must be one of the options" }],
    };
    expect(detailMessage(detail)).toBe("Invalid content: answer: answer must be one of the options");
  });

  it("falls back to the status when the body has no detail", () => {
    expect(toApiError(502, null).message).toBe("HTTP 502");
    expect(toApiError(500, "<html>").message).toBe("HTTP 500");
  });

  it("extracts per-line shortages and ignores malformed entries", () => {
    const error = toApiError(409, {
      detail: {
        message: "Not enough questions",
        shortages: [
          { topic_id: 1, level: "easy", requested: 3, available: 1, missing: 2 },
          { topic_id: "x" },
        ],
      },
    });
    expect(shortagesOf(error)).toEqual([
      { topic_id: 1, level: "easy", requested: 3, available: 1, missing: 2 },
    ]);
    expect(shortagesOf(new Error("x"))).toEqual([]);
  });

  it("shows Vietnamese text and keeps the server detail only for conflict and invalid", () => {
    expect(messageFor(toApiError(401, { detail: "Not authenticated" }))).toBe(
      "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
    );
    expect(messageFor(toApiError(409, { detail: "Exam has no items" }))).toBe("Exam has no items");
    expect(messageFor(toApiError(500, { detail: "boom" }))).toBe(
      "Máy chủ đang gặp lỗi. Thử lại sau.",
    );
    expect(messageFor(new Error("x"))).toBe("Có lỗi không xác định. Thử lại sau.");
  });
});

describe("retry policy", () => {
  it("retries network and 5xx failures but never 4xx", () => {
    expect(isRetryable(toApiError(0, null))).toBe(true);
    expect(isRetryable(toApiError(503, null))).toBe(true);
    expect([401, 403, 404, 409, 422, 429].map((s) => isRetryable(toApiError(s, null)))).toEqual([
      false, false, false, false, false, false,
    ]);
  });
});
