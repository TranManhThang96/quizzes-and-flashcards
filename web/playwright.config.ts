import { defineConfig, devices } from "@playwright/test";

// Needs a running API (see docs/plans/2026-11-03-spa-pwa-frontend.md, Task 13).
// E2E_BASE_URL is the single origin that serves both the SPA and /api. It must equal
// QUIZZ_APP_ORIGIN, because the API rejects writes whose Origin differs.
const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:8088";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: {
    ...devices["Pixel 5"],
    viewport: { width: 390, height: 844 },
    baseURL,
    // The tests exercise the app; the service worker has its own checks in the plan.
    serviceWorkers: "block",
    trace: "retain-on-failure",
  },
  projects: [{ name: "mobile-chromium" }],
});
