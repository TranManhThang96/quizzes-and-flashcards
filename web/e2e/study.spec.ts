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

  await page.goto(`/study?topic_id=${seed.topicId}&level=easy`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hiện đáp án" })).toBeDisabled();
  await sure(page);
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  await expect(page.getByRole("region", { name: "Mặt sau của thẻ" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Mặt sau của thẻ" })).toContainText("Mặt sau");

  // Grade with the 3 key ("Được"); the summary counts it.
  await page.keyboard.press("3");
  await expect(page.getByText("2/2", { exact: true })).toBeVisible();

  // The next card starts with nothing chosen.
  await expect(page.getByRole("button", { name: "Hiện đáp án" })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Hoàn toàn chắc chắn/ })).toHaveAttribute("aria-pressed", "false");
  await sure(page, /Hoàn toàn chắc chắn/);
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  await page.getByRole("button", { name: /^Được/ }).click();

  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(2);
});

test("question cards: pick confidence, choose, see the answer, grade by result", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=hard`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();

  await expect(page.getByRole("button", { name: RIGHT, exact: true })).toBeDisabled();
  await sure(page);
  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đúng" })).toBeVisible();
  await expect(page.getByText("Giải thích")).toBeVisible();
  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText("2/2", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: WRONG, exact: true })).toBeDisabled();
  await sure(page, /Đoán/);
  await page.getByRole("button", { name: WRONG, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Chưa đúng" })).toBeVisible();
  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(2);
});

test("open question: answer, see reference answer, self-grade", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=medium`);
  await expect(page.getByText("1/1", { exact: true })).toBeVisible();
  const textarea = page.getByLabel("Câu trả lời của bạn");
  await expect(textarea).toBeDisabled();
  await sure(page);
  await textarea.fill("Lãi tính trên cả gốc lẫn lãi.");
  await textarea.press("ArrowRight");
  await expect(textarea).toHaveValue("Lãi tính trên cả gốc lẫn lãi.");
  await expect(page.getByText("1/1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Gửi câu trả lời" }).click();
  await expect(page.getByRole("region", { name: "Đáp án tham chiếu" })).toContainText("Đáp án tham chiếu");
  await expect(page.getByRole("region", { name: "Đáp án tham chiếu" })).toContainText("Ý một");
  await expect(page.getByRole("button", { name: "Bỏ qua thẻ này" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Kết thúc" })).toBeDisabled();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("region", { name: "Đáp án tham chiếu" })).toBeVisible();
  await page.getByRole("button", { name: /^Được/ }).click();
  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(1);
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
