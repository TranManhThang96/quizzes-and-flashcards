import { useApiFailed } from "../api/status";
import { useOnline } from "../hooks/useOnline";
import { bannerState, bannerText } from "../lib/online";

export function OfflineBanner() {
  const text = bannerText(bannerState(useOnline(), useApiFailed()));
  if (!text) return null;
  return (
    <p
      role="status"
      className="border-b border-line bg-warn-soft px-4 py-2 text-center text-sm text-warn"
    >
      {text}
    </p>
  );
}
