import type { Page } from "@playwright/test";
import { expect, RIGHT, signIn, test, WRONG } from "./fixtures";

/** Confidence is mandatory before any answer is shown or chosen. */
async function sure(page: Page, level: RegExp = /Khá chắc chắn/): Promise<void> {
  await page.getByRole("button", { name: level }).click();
}

test("login -> today -> grade flashcards by tap and by keyboard", async ({ page, seed }) => {
  await signIn(page, seed);

  await expect(page.getByTestId("due-today")).toBeVisible();
  await expect(page.getByTestId("streak")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Điều hướng chính" })).toBeVisible();

  // New cards are drawn at random from every published item, so the Today screen
  // cannot be used to reach the seed topic deterministically. Filter by URL instead.
  await page.goto(`/study?topic_id=${seed.topicId}&level=easy`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();

  // Card 1: confidence by tap, reveal by tap, grade by tap.
  await sure(page);
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  await expect(page.getByRole("region", { name: "Mặt sau của thẻ" })).toBeVisible();
  await page.getByRole("button", { name: /^Được/ }).click();

  // Card 2: keyboard only. "d" = Khá chắc chắn moves focus to the card; Enter flips it; 3 = "good".
  await expect(page.getByText("2/2", { exact: true })).toBeVisible();
  await page.keyboard.press("d");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Mặt sau của thẻ" })).toBeVisible();
  await page.keyboard.press("3");

  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(2);
});

test("flashcards ask for confidence before every reveal", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=easy`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();

  const reveal = page.getByRole("button", { name: "Hiện đáp án" });
  await expect(reveal).toBeDisabled();
  await sure(page, /Hoàn toàn chắc chắn/);
  await expect(page.getByRole("button", { name: /Hoàn toàn chắc chắn/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await reveal.click();
  await page.getByRole("button", { name: /^Được/ }).click();

  // The next card starts with nothing chosen: confidence never carries over.
  await expect(page.getByText("2/2", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hiện đáp án" })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Hoàn toàn chắc chắn/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("question cards: pick confidence, choose, see the answer, grade by result", async ({
  page,
  seed,
}) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=hard`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();

  await expect(page.getByRole("button", { name: RIGHT, exact: true })).toBeDisabled();
  await sure(page);
  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đúng" })).toBeVisible();
  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText("2/2", { exact: true })).toBeVisible();
  await sure(page, /Đoán/);
  await page.getByRole("button", { name: WRONG, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Chưa đúng" })).toBeVisible();
  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(2);
});

test("study session shows a summary", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=easy`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();

  await sure(page);
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  await page.getByRole("button", { name: /^Được/ }).click();
  await expect(page.getByText("2/2", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Kết thúc" }).click();
  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  await expect(page.getByText("100%", { exact: true })).toBeVisible();
  await expect(page.getByText(/1 thẻ ·/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Về hôm nay" }).last()).toBeVisible();
});

test("study honours a stored dark theme on a direct load", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.evaluate(() => localStorage.setItem("theme", "dark"));
  await page.goto(`/study?topic_id=${seed.topicId}&level=easy`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
