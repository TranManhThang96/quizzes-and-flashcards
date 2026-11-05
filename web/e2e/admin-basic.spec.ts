import { expect, signInAsAdmin, test } from "./fixtures";

test("admin creates a user", async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "Tài khoản" })).toBeVisible();

  const username = `ui-${Date.now().toString(36)}`;
  const form = page.getByRole("form", { name: "Tạo tài khoản" });
  await form.getByLabel("Tên đăng nhập").fill(username);
  await form.getByLabel("Mật khẩu").fill("ui-pass-12345");
  await form.getByRole("button", { name: "Tạo" }).click();

  await expect(page.getByRole("cell", { name: username, exact: true })).toBeVisible();
});

test("admin adds a topic", async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/topics");

  const name = `Chủ đề ${Date.now().toString(36)}`;
  await page.getByLabel("Tên chủ đề mới").fill(name);
  await page.getByRole("button", { name: "Thêm" }).click();

  await expect(page.locator(`input[value="${name}"]`)).toBeVisible();
});

test("admin approves a draft: it leaves the queue and becomes published", async ({
  page,
  seed,
  admin,
}) => {
  const front = `Nháp ${seed.username}`;
  const response = await admin.post("/api/admin/items", {
    data: {
      topic_id: seed.topicId,
      level: "medium",
      kind: "flashcard",
      content: { front, back: "Mặt sau" },
    },
  });
  expect(response.status()).toBe(201);
  const draft = (await response.json()) as { id: number; status: string };
  expect(draft.status).toBe("draft");

  await signInAsAdmin(page);
  await page.goto("/admin/drafts");
  const card = page.getByRole("article").filter({ hasText: front });
  await expect(card).toBeVisible();

  await card.getByRole("button", { name: "Xuất bản" }).click();
  await expect(card).toHaveCount(0);

  const published = (await (
    await admin.get(`/api/admin/items?status=published&topic_id=${seed.topicId}&limit=200`)
  ).json()) as { id: number }[];
  expect(published.map((item) => item.id)).toContain(draft.id);
});
