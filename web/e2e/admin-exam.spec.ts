import { expect, signInAsAdmin, test } from "./fixtures";

test("admin builds an exam: live totals, shortage, replace one question, create, publish", async ({
  page,
  seed,
  admin,
}) => {
  await signInAsAdmin(page);
  await page.goto("/admin/exams");
  await expect(page.getByRole("heading", { name: "Đề kiểm tra" })).toBeVisible();

  // The seed topic holds exactly two published hard questions.
  await page.getByLabel("Chủ đề của dòng").selectOption(String(seed.topicId));
  await page.getByLabel("Level của dòng").selectOption("hard");
  await page.getByLabel("Số câu của dòng").fill("3");
  await expect(page.getByTestId("totals")).toContainText("Tổng: 3 câu");
  await expect(page.getByTestId("totals")).toContainText("hard 3");

  // Asking for 3 when only 2 exist: report the gap, never borrow from elsewhere.
  await page.getByRole("button", { name: "Xem trước" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "thiếu 1 câu" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tạo đề nháp" })).toBeDisabled();

  await page.getByLabel("Số câu của dòng").fill("1");
  await expect(page.getByTestId("totals")).toContainText("Tổng: 1 câu");
  await page.getByRole("button", { name: "Xem trước" }).click();
  await expect(page.getByRole("heading", { name: "Bản xem trước" })).toBeVisible();
  await expect(page.getByText("1 câu", { exact: true })).toBeVisible();

  const picked = page.getByRole("listitem").filter({ hasText: "E2E câu" }).first();
  const before = await picked.innerText();
  await picked.getByRole("button", { name: "Đổi câu" }).click();
  await expect(picked).not.toHaveText(before);

  const title = `${seed.examTitle} (builder)`;
  await page.getByLabel("Tiêu đề").fill(title);
  await page.getByRole("button", { name: "Tạo đề nháp" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã tạo đề nháp" })).toBeVisible();

  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row).toContainText("Nháp");
  await row.getByRole("button", { name: "Xuất bản" }).click();
  await expect(row).toContainText("Đã xuất bản");

  const exams = (await (await admin.get("/api/admin/exams")).json()) as {
    title: string;
    status: string;
    item_count: number;
  }[];
  expect(exams.find((exam) => exam.title === title)).toMatchObject({
    status: "published",
    item_count: 1,
  });
});
