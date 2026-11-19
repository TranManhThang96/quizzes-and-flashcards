import { expect, signInAsAdmin, test } from "./fixtures";

test("admin creates a user", async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "Tài khoản" })).toBeVisible();

  const username = `ui-${Date.now().toString(36)}`;
  await page.getByRole("button", { name: "Tạo tài khoản" }).click();
  const drawer = page.getByRole("dialog", { name: "Tạo tài khoản" });
  await drawer.getByLabel("Tên đăng nhập").fill(username);
  await drawer.getByLabel("Mật khẩu").fill("ui-pass-12345");
  await drawer.getByRole("button", { name: "Tạo tài khoản" }).click();

  await expect(page.getByRole("cell", { name: username, exact: true })).toBeVisible();
});

test("admin adds a topic", async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/topics");

  const name = `Chủ đề ${Date.now().toString(36)}`;
  await page.getByRole("button", { name: "Thêm chủ đề" }).click();
  const dialog = page.getByRole("dialog", { name: "Thêm chủ đề" });
  await dialog.getByLabel("Tên chủ đề").fill(name);
  await dialog.getByRole("button", { name: "Tạo" }).click();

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
  const row = page.getByRole("row").filter({ hasText: front });
  await expect(row).toBeVisible();

  await row.getByRole("checkbox").check();
  await page.getByRole("button", { name: /^Xuất bản 1$/ }).click();
  await expect(row).toHaveCount(0);

  const published = (await (
    await admin.get(`/api/admin/items?status=published&topic_id=${seed.topicId}&limit=200`)
  ).json()) as { id: number }[];
  expect(published.map((item) => item.id)).toContain(draft.id);
});

test("admin edits a question answer through the form", async ({ page, seed, admin }) => {
  // A question outside any published exam: answers in published exams are locked.
  const prompt = `Sửa đáp án ${Date.now().toString(36)}`;
  const created = await admin.post("/api/admin/items", {
    data: {
      topic_id: seed.topicId,
      level: "medium",
      kind: "question",
      content: { type: "mcq", prompt, options: ["Đáp án đúng", "Đáp án sai"], answer: "Đáp án đúng", explanation: "" },
    },
  });
  expect(created.status()).toBe(201);
  const item = (await created.json()) as { id: number };

  await signInAsAdmin(page);
  await page.goto("/admin/items");
  await page.getByLabel("Chủ đề").selectOption(String(seed.topicId));
  await page.getByLabel("Loại").selectOption("question");
  await page.getByLabel("Tìm trong trang này…").fill(prompt);
  await page.getByRole("row").filter({ hasText: prompt }).first().click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: "Đáp án" }).nth(1).check();
  await dialog.getByRole("button", { name: "Lưu", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã lưu item" })).toBeVisible();

  const saved = (await (await admin.get(`/api/admin/items/${item.id}`)).json()) as {
    content: { answer: string };
  };
  expect(saved.content.answer).toBe("Đáp án sai");
});
