export type BannerState = "none" | "offline" | "unreachable";

/**
 * `online` is navigator.onLine. `apiFailed` is true after the last API call
 * failed at the network level. A device that says it is online can still
 * lose the server, so the two cases get different wording.
 */
export function bannerState(online: boolean, apiFailed: boolean): BannerState {
  if (!online) return "offline";
  return apiFailed ? "unreachable" : "none";
}

export function bannerText(state: BannerState): string | null {
  if (state === "offline") return "Bạn đang offline. Cần mạng để học và làm đề.";
  if (state === "unreachable") return "Không kết nối được máy chủ. Đang thử lại.";
  return null;
}
