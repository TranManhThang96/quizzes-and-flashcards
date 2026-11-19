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

  const dialog = page.getByRole("dialog", { name: "Nộp bài?" });
  await expect(dialog).toContainText("Bạn đã trả lời tất cả các câu.");
  await dialog.getByRole("button", { name: "Nộp bài" }).click();

  await expect(page.getByTestId("exam-result")).toHaveText("2/2 câu đúng · 100/100 điểm");

  // The submitted attempt is reachable from the history tab without starting a new one.
  await page.getByRole("link", { name: "Về danh sách đề" }).click();
  await page.getByRole("button", { name: /^Lịch sử/ }).click();
  await expect(
    page.getByRole("link", { name: new RegExp(`${seed.examTitle}.*2/2 đúng`) }),
  ).toBeVisible();
});

test("a submitted attempt reopens as a result from history", async ({ page, seed }) => {
  await signIn(page, seed);

  await page.getByRole("link", { name: "Đề", exact: true }).click();
  await page.getByRole("link", { name: new RegExp(seed.examTitle) }).click();
  await page.getByRole("button", { name: "Bắt đầu / làm tiếp" }).click();
  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await expect(page.getByText("Đã lưu")).toBeVisible();

  // Open the unfinished attempt from history so its pre-submit state is cached,
  // then finish and submit it. A full load clears the 15 s history cache.
  await page.goto("/exams");
  await page.getByRole("button", { name: /^Lịch sử/ }).click();
  await page.getByRole("link", { name: new RegExp(`${seed.examTitle}.*chưa nộp`) }).click();
  await expect(page.getByText(/Câu 2\/2/)).toBeVisible();
  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await page.getByRole("button", { name: "Nộp bài" }).click();
  await page.getByRole("dialog", { name: "Nộp bài?" }).getByRole("button", { name: "Nộp bài" }).click();
  await expect(page.getByTestId("exam-result")).toHaveText("2/2 câu đúng · 100/100 điểm");

  // Reopening the same row must show the stored result, not an editable runner.
  await page.getByRole("link", { name: "Về danh sách đề" }).click();
  await page.getByRole("button", { name: /^Lịch sử/ }).click();
  await page.getByRole("link", { name: new RegExp(`${seed.examTitle}.*2/2 đúng`) }).click();
  await expect(page.getByTestId("exam-result")).toBeVisible();
});

test("submitting an attempt graded elsewhere loads its result", async ({ page, seed }) => {
  await signIn(page, seed);

  await page.getByRole("link", { name: "Đề", exact: true }).click();
  await page.getByRole("link", { name: new RegExp(seed.examTitle) }).click();
  await page.getByRole("button", { name: "Bắt đầu / làm tiếp" }).click();
  await expect(page.getByText(/Câu 1\/2/)).toBeVisible();

  // Grade the attempt behind the runner's back: a lost response or a second tab.
  const attempts = await (await page.request.get("/api/attempts")).json();
  const open = attempts.find((entry: { submitted_at: string | null }) => entry.submitted_at === null);
  expect(open).toBeTruthy();
  const submitted = await page.request.post(`/api/attempts/${open.id}/submit`, {
    headers: { Origin: new URL(page.url()).origin },
  });
  expect(submitted.ok()).toBe(true);

  await page.getByRole("button", { name: "Câu sau" }).click();
  await page.getByRole("button", { name: "Nộp bài" }).click();
  await page.getByRole("dialog", { name: "Nộp bài?" }).getByRole("button", { name: "Nộp bài" }).click();

  await expect(page.getByTestId("exam-result")).toBeVisible();
});
