import { describe, expect, it } from "vitest";
import { jobRefetchInterval, jobStatusText, jobsRefetchInterval } from "./jobs";

describe("job polling", () => {
  it("polls every 2 s while a job is queued or running and stops when all are settled", () => {
    expect(jobsRefetchInterval([{ status: "succeeded" }, { status: "queued" }])).toBe(2000);
    expect(jobsRefetchInterval([{ status: "running" }])).toBe(2000);
    expect(jobsRefetchInterval([{ status: "succeeded" }, { status: "failed" }])).toBe(false);
    expect(jobsRefetchInterval([])).toBe(false);
    expect(jobsRefetchInterval(undefined)).toBe(false);
  });

  it("polls a single job every 2 s until it settles, and not before it has loaded", () => {
    expect(jobRefetchInterval({ status: "queued" })).toBe(2000);
    expect(jobRefetchInterval({ status: "running" })).toBe(2000);
    expect(jobRefetchInterval({ status: "succeeded" })).toBe(false);
    expect(jobRefetchInterval({ status: "failed" })).toBe(false);
    expect(jobRefetchInterval(undefined)).toBe(false);
  });

  it("words each status, including created and skipped counts", () => {
    expect(jobStatusText({ status: "queued", attempts: 0, error: null, result: null })).toBe("Đang chờ");
    expect(jobStatusText({ status: "running", attempts: 2, error: null, result: null })).toBe("Đang chạy (lần 2)");
    expect(
      jobStatusText({ status: "succeeded", attempts: 1, error: null, result: { created: 7, skipped: 2 } }),
    ).toBe("Xong: tạo 7, bỏ 2 trùng");
    expect(jobStatusText({ status: "failed", attempts: 3, error: "LLM timeout", result: null })).toBe(
      "Lỗi: LLM timeout",
    );
  });
});
