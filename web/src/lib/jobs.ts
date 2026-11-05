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

export function jobStatusText(job: Pick<Job, "status" | "attempts" | "error" | "result">): string {
  const result = job.result as { created?: number; skipped?: number } | null;
  switch (job.status) {
    case "queued":
      return "Đang chờ";
    case "running":
      return job.attempts > 1 ? `Đang chạy (lần ${job.attempts})` : "Đang chạy";
    case "succeeded":
      return `Xong: tạo ${result?.created ?? 0}, bỏ ${result?.skipped ?? 0} trùng`;
    case "failed":
      return `Lỗi: ${job.error ?? "không rõ"}`;
    default:
      return job.status;
  }
}
