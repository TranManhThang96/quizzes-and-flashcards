import { expect, RIGHT, signIn, test } from "./fixtures";

test("login -> open exam -> answer -> resume -> submit", async ({ page, seed }) => {
  await signIn(page, seed);

  await page.getByRole("link", { name: "Đề", exact: true }).click();
  await page.getByRole("link", { name: new RegExp(seed.examTitle) }).click();
  await page.getByRole("button", { name: "Bắt đầu / làm tiếp" }).click();

  await expect(page.getByText(/Câu 1\/2/)).toBeVisible();
  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await expect(page.getByText("Đã lưu")).toBeVisible();

  // Leave and come back: the saved answer survives and the runner resumes at question 2.
  await page.reload();
  await page.getByRole("button", { name: "Bắt đầu / làm tiếp" }).click();
  await expect(page.getByText(/Câu 2\/2/)).toBeVisible();
  await expect(page.getByText(/đã trả lời 1\/2/)).toBeVisible();

  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await expect(page.getByText("Đã lưu")).toBeVisible();
  await page.getByRole("button", { name: "Nộp bài" }).click();

  await expect(page.getByTestId("exam-result")).toHaveText("2/2 câu đúng · 100/100 điểm");
});
