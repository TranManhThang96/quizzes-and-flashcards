import { describe, expect, it } from "vitest";
import { jobRefetchInterval, jobStatusText, jobsRefetchInterval, progressOf } from "./jobs";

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
      jobStatusText({
        status: "succeeded",
        attempts: 1,
        error: null,
        result: { generated: 7, duplicate_in_job: 2 },
      }),
    ).toBe("Xong: sinh 7 câu, bỏ 2 trùng trong job");
    expect(jobStatusText({ status: "failed", attempts: 3, error: "LLM timeout", result: null })).toBe(
      "Lỗi: LLM timeout",
    );
  });
});

describe("progressOf", () => {
  const params = { kind: "question", levels: [{ level: "easy", count: 20 }, { level: "hard", count: 30 }] };

  it("is zero before the job reports generation", () => {
    expect(progressOf({ result: null, params })).toEqual({ done: 0, total: 50, percent: 0 });
  });
  it("tracks half the requested items", () => {
    expect(progressOf({ result: { generated: 25 }, params })).toEqual({ done: 25, total: 50, percent: 50 });
  });
  it("caps at 100 percent and never divides by zero", () => {
    expect(progressOf({ result: { generated: 60 }, params })).toEqual({ done: 60, total: 50, percent: 100 });
    expect(progressOf({ result: null, params: { levels: [] } })).toEqual({ done: 0, total: 0, percent: 0 });
  });
});
