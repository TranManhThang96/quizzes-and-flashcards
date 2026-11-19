import type { Job } from "../api/types";

export function isActive(job: Pick<Job, "status">): boolean {
  return job.status === "queued" || job.status === "running";
}

/** Poll one job (GET /api/admin/jobs/{id}) every 2 s until it settles. */
export function jobRefetchInterval(job: Pick<Job, "status"> | undefined): number | false {
  return job !== undefined && isActive(job) ? 2000 : false;
}

/** Poll the list every 2 s while any job is queued or running, otherwise stop. */
export function jobsRefetchInterval(jobs: readonly Pick<Job, "status">[] | undefined): number | false {
  return jobs?.some(isActive) ? 2000 : false;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Requested total from `params.levels`, tolerant of a malformed payload. */
export function requestedTotal(params: unknown): number {
  const levels = record(params)?.["levels"];
  if (!Array.isArray(levels)) return 0;
  return levels.reduce((sum, entry) => {
    const count = record(entry)?.["count"];
    return sum + (typeof count === "number" && count > 0 ? count : 0);
  }, 0);
}

/** Generation progress: `result.generated` over the requested item count. */
export function progressOf(job: { result: unknown; params: unknown }): {
  done: number;
  total: number;
  percent: number;
} {
  const generated = record(job.result)?.["generated"];
  const done = typeof generated === "number" && generated > 0 ? generated : 0;
  const total = requestedTotal(job.params);
  if (total === 0) return { done, total, percent: 0 };
  return { done, total, percent: Math.min(100, Math.round((done / total) * 100)) };
}

export function jobStatusText(job: Pick<Job, "status" | "attempts" | "error" | "result">): string {
  const result = record(job.result);
  switch (job.status) {
    case "queued":
      return "Đang chờ";
    case "running":
      return job.attempts > 1 ? `Đang chạy (lần ${job.attempts})` : "Đang chạy";
    case "succeeded": {
      const generated = typeof result?.["generated"] === "number" ? result["generated"] : 0;
      const duplicate = typeof result?.["duplicate_in_job"] === "number" ? result["duplicate_in_job"] : 0;
      return `Xong: sinh ${generated} câu, bỏ ${duplicate} trùng trong job`;
    }
    case "failed":
      return `Lỗi: ${job.error ?? "không rõ"}`;
    default:
      return job.status;
  }
}
