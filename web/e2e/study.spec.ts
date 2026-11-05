import { expect, RIGHT, signIn, test, WRONG } from "./fixtures";

test("login -> today -> grade flashcards by tap and by keyboard", async ({ page, seed }) => {
  await signIn(page, seed);

  await expect(page.getByTestId("due-today")).toBeVisible();
  await expect(page.getByTestId("streak")).toBeVisible();

  // New cards are drawn at random from every published item, so the seed topic is not
  // guaranteed a place on Today. The Study screen's own filters are deterministic.
  await page.getByRole("link", { name: /Bắt đầu ôn/ }).click();
  await page.getByLabel("Chủ đề").selectOption(String(seed.topicId));
  await page.getByLabel("Level").selectOption("easy");
  await expect(page.getByText("Thẻ 1/2")).toBeVisible();

  // Card 1: tap to reveal, tap a grade.
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  await expect(page.getByRole("region", { name: "Mặt sau của thẻ" })).toBeVisible();
  await page.getByRole("button", { name: /^Được/ }).click();

  // Card 2: keyboard only. The card button has focus on mount; Enter flips it, 3 = "good".
  await expect(page.getByText("Thẻ 2/2")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Mặt sau của thẻ" })).toBeVisible();
  await page.keyboard.press("3");

  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(2);
});

test("question cards: choose, see the answer, grade by result", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=hard`);
  await expect(page.getByText("Thẻ 1/2")).toBeVisible();

  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đúng" })).toBeVisible();
  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText("Thẻ 2/2")).toBeVisible();
  await page.getByRole("button", { name: WRONG, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Chưa đúng" })).toBeVisible();
  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(2);
});
