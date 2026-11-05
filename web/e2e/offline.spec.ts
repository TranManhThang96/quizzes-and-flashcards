import { expect, signIn, test } from "./fixtures";

// The only spec that needs the service worker, so it opts back in.
test.use({ serviceWorkers: "allow" });

test("offline: shell still opens, offline screen shows, /api is never served from cache", async ({
  page,
  context,
  seed,
}) => {
  await signIn(page, seed);

  // Wait until the worker controls the page, i.e. the app shell is precached.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await context.setOffline(true);

  const apiFromCache = await page.evaluate(async () => {
    try {
      const response = await fetch("/api/stats");
      return `served:${response.status}`;
    } catch {
      return "network-error";
    }
  });
  expect(apiFromCache).toBe("network-error");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Bạn đang offline" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Thử lại" })).toBeVisible();

  await context.setOffline(false);
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByRole("heading", { name: "Hôm nay" })).toBeVisible();
});
