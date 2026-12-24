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

test("admin limits: patch minutes, new concepts per day and busy minutes", async ({ page, admin }) => {
  const username = `lim-${Date.now().toString(36)}`;
  const created = await admin.post("/api/admin/users", {
    data: { username, password: "ui-pass-12345", role: "user" },
  });
  const user = (await created.json()) as { id: number };
  const patched = await admin.patch(`/api/admin/users/${user.id}`, {
    data: { daily_minutes: 30, daily_new_concepts: 3, busy_minutes: 5 },
  });
  expect(patched.status()).toBe(200);
  expect(await patched.json()).toMatchObject({
    daily_minutes: 30, daily_new_concepts: 3, busy_minutes: 5,
  });
  await signInAsAdmin(page);
  await page.goto("/admin/users");
  await expect(page.getByRole("columnheader", { name: "Phút/ngày" })).toBeVisible();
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
  page, seed, admin,
}) => {
  const front = `Nháp ${seed.username}`;
  const response = await admin.post("/api/admin/questions", {
    data: {
      topic_id: seed.topicId,
      concept: { title: front, summary: "" },
      format: "flashcard", mastery_level: 1, level: "medium",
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
    await admin.get(`/api/admin/questions?status=published&topic_id=${seed.topicId}&format=flashcard&limit=200`)
  ).json()) as { id: number }[];
  expect(published.map((question) => question.id)).toContain(draft.id);
});

test("admin edits a multiple-choice answer through the six-format editor", async ({
  page, seed, admin,
}) => {
  const prompt = `Sửa đáp án ${Date.now().toString(36)}`;
  const created = await admin.post("/api/admin/questions", {
    data: {
      topic_id: seed.topicId,
      concept: { title: prompt, summary: "" },
      format: "mcq", mastery_level: 2, level: "medium",
      content: { prompt, options: ["Đáp án đúng", "Đáp án sai"], answer: "Đáp án đúng", explanation: "" },
    },
  });
  expect(created.status()).toBe(201);
  const question = (await created.json()) as { id: number };

  await signInAsAdmin(page);
  await page.goto("/admin/questions");
  await page.getByLabel("Chủ đề", { exact: true }).selectOption(String(seed.topicId));
  await page.getByLabel("Định dạng", { exact: true }).selectOption("mcq");
  await page.getByLabel("Tìm trong trang này…").fill(prompt);
  await page.getByRole("row").filter({ hasText: prompt }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: "Đáp án" }).nth(1).check();
  await dialog.getByRole("button", { name: "Lưu", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã lưu câu hỏi" })).toBeVisible();

  const saved = (await (await admin.get(`/api/admin/questions/${question.id}`)).json()) as {
    content: { answer: string };
  };
  expect(saved.content.answer).toBe("Đáp án sai");
});

test("admin creates a short-answer question and merges two concepts", async ({ page, seed }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/questions");
  const stamp = Date.now().toString(36);
  await page.getByRole("button", { name: "Thêm câu hỏi" }).click();
  const create = page.getByRole("dialog", { name: "Câu hỏi mới" });
  await create.getByLabel("Chủ đề").selectOption(String(seed.topicId));
  await create.getByLabel("Định dạng").selectOption("short_answer");
  await create.getByLabel("Tên khái niệm mới").fill(`Khái niệm UI ${stamp}`);
  await create.getByLabel("Câu hỏi", { exact: true }).fill(`Vì sao lãi kép quan trọng ${stamp}?`);
  await create.getByLabel("Đáp án tham chiếu").fill("Vì lãi sinh trên lãi.");
  await create.getByLabel("Ý chính 1", { exact: true }).fill("Lãi trên gốc");
  await create.getByRole("button", { name: "Lưu", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã tạo câu hỏi" })).toBeVisible();

  await page.goto("/admin/concepts");
  await page.getByLabel("Chủ đề", { exact: true }).selectOption(String(seed.topicId));
  for (const name of [`Gộp A ${stamp}`, `Gộp B ${stamp}`]) {
    await page.getByRole("button", { name: "Thêm khái niệm" }).click();
    const modal = page.getByRole("dialog", { name: "Thêm khái niệm" });
    await modal.getByLabel("Tên khái niệm").fill(name);
    await modal.getByRole("button", { name: "Lưu", exact: true }).click();
  }
  const rows = page.getByRole("row").filter({ hasText: /Gộp [AB]/ });
  await rows.nth(0).getByRole("checkbox").check();
  await rows.nth(1).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Gộp vào…" }).click();
  await page.getByRole("dialog", { name: "Gộp khái niệm" }).getByRole("button", { name: "Gộp", exact: true }).click();
  await expect(rows).toHaveCount(1);
});
