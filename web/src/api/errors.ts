export type ErrorKind =
  | "network"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "too_large"
  | "invalid"
  | "rate_limited"
  | "server"
  | "unknown";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly kind: ErrorKind,
    readonly detail: unknown,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface Shortage {
  topic_id: number;
  level: string;
  requested: number;
  available: number;
  missing: number;
}

export function kindForStatus(status: number): ErrorKind {
  if (status === 0) return "network";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 413) return "too_large";
  if (status === 422) return "invalid";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server";
  return "unknown";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The human-readable part of a FastAPI `detail`, or null when there is none. */
export function detailMessage(detail: unknown): string | null {
  if (typeof detail === "string") return detail.trim() || null;
  if (Array.isArray(detail)) {
    const parts = detail
      .map((entry) => {
        if (!isRecord(entry) || typeof entry.msg !== "string") return null;
        const loc = Array.isArray(entry.loc)
          ? entry.loc.filter((part) => part !== "body").join(".")
          : "";
        return loc ? `${loc}: ${entry.msg}` : entry.msg;
      })
      .filter((part): part is string => part !== null);
    return parts.length > 0 ? parts.join("; ") : null;
  }
  if (isRecord(detail)) {
    const base = typeof detail.message === "string" ? detail.message : null;
    const nested = detailMessage(detail.errors);
    if (base && nested) return `${base}: ${nested}`;
    return base ?? nested;
  }
  return null;
}

export function toApiError(status: number, body: unknown): ApiError {
  const detail = isRecord(body) && "detail" in body ? body.detail : null;
  const kind = kindForStatus(status);
  return new ApiError(status, kind, detail, detailMessage(detail) ?? `HTTP ${status}`);
}

export function networkError(): ApiError {
  return new ApiError(0, "network", null, "Network request failed");
}

export function isNetworkError(error: unknown): boolean {
  return error instanceof ApiError && error.kind === "network";
}

/** Vietnamese text for the user. Server detail is shown only where it helps. */
export function messageFor(error: unknown): string {
  if (!(error instanceof ApiError)) return "Có lỗi không xác định. Thử lại sau.";
  const server = detailMessage(error.detail);
  switch (error.kind) {
    case "network":
      return "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.";
    case "unauthorized":
      return "Phiên đăng nhập đã hết. Hãy đăng nhập lại.";
    case "forbidden":
      return "Bạn không có quyền thực hiện thao tác này.";
    case "not_found":
      return "Không tìm thấy dữ liệu.";
    case "conflict":
      return server ?? "Dữ liệu vừa thay đổi. Tải lại rồi thử lại.";
    case "too_large":
      return "Tệp hoặc nội dung quá lớn.";
    case "invalid":
      return server ?? "Dữ liệu không hợp lệ.";
    case "rate_limited":
      return "Thử quá nhiều lần. Đợi vài phút rồi thử lại.";
    case "server":
      return "Máy chủ đang gặp lỗi. Thử lại sau.";
    default:
      return server ?? "Có lỗi không xác định. Thử lại sau.";
  }
}

/** Per-line shortages from a 409 "Not enough questions" response. */
export function shortagesOf(error: unknown): Shortage[] {
  if (!(error instanceof ApiError) || !isRecord(error.detail)) return [];
  const raw = error.detail.shortages;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is Shortage =>
      isRecord(entry) &&
      typeof entry.topic_id === "number" &&
      typeof entry.level === "string" &&
      typeof entry.requested === "number" &&
      typeof entry.available === "number" &&
      typeof entry.missing === "number",
  );
}

/** Retry only failures that can heal by themselves: no connection, or a 5xx. */
export function isRetryable(error: unknown): boolean {
  return !(error instanceof ApiError) || error.kind === "network" || error.kind === "server";
}
