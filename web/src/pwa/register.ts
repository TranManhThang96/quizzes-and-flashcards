import { registerSW } from "virtual:pwa-register";
import { announceUpdate } from "./updateStore";

const HOUR_MS = 60 * 60 * 1000;

/** Registers the service worker in production builds only. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD) return;
  const update = registerSW({
    onNeedRefresh() {
      announceUpdate(() => void update(true));
    },
    // An installed PWA can stay open for days: look for a new version hourly.
    onRegisteredSW(_url, registration) {
      if (registration) setInterval(() => void registration.update(), HOUR_MS);
    },
  });
}
