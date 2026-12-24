import { expect, RIGHT, signIn, test, WRONG } from "./fixtures";

test("a confident wrong answer shows up as a blind spot on the Kiến thức page", async ({
  page,
  seed,
}) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=hard`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();

  // Question 1: completely sure, and wrong. Question 2: completely sure, right.
  await page.getByRole("button", { name: /Hoàn toàn chắc chắn/ }).click();
  await page.getByRole("button", { name: WRONG, exact: true }).click();
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await expect(page.getByText("2/2", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Hoàn toàn chắc chắn/ }).click();
  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await expect(page.getByText("Xong lượt ôn")).toBeVisible();

  await page.getByRole("link", { name: "Kiến thức" }).click();
  await expect(page).toHaveURL(/\/insights$/);
  await expect(page.getByRole("heading", { name: "Điểm mù" })).toBeVisible();

  const spots = page.getByTestId("blind-spot");
  await expect(spots).toHaveCount(1);
  await expect(spots.first()).toContainText("Sai 1 lần · tự tin TB 4.0/4");

  const topic = page.getByTestId(`topic-${seed.topicId}`);
  await expect(topic).toContainText("50%");
  await expect(topic).toContainText("95");
  await expect(topic).toContainText("Có dấu hiệu hiểu sai");

  // The activity chart that used to live on /stats moved here.
  await expect(page.getByRole("heading", { name: "Lượt ôn theo ngày" })).toBeVisible();
});

test("the old /stats route is gone", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.goto("/stats");
  await expect(page.getByRole("heading", { name: "Không tìm thấy trang" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Thống kê" })).toHaveCount(0);
});
