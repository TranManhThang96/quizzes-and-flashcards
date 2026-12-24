import { expect, request, test as base, type APIRequestContext, type Page } from "@playwright/test";

/** One isolated user, topic, content and exam per test. */
export interface Seed {
  username: string;
  password: string;
  topicId: number;
  examTitle: string;
}

export const RIGHT = "Đáp án đúng";
export const WRONG = "Đáp án sai";

async function post(api: APIRequestContext, path: string, data?: unknown): Promise<any> {
  const response = await api.post(path, { data });
  if (!response.ok()) {
    throw new Error(`POST ${path} -> ${response.status()} ${await response.text()}`);
  }
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function createQuestion(
  admin: APIRequestContext,
  topicId: number,
  body: {
    concept: string;
    format: string;
    mastery_level: number;
    level: "easy" | "medium" | "hard";
    content: Record<string, unknown>;
  },
): Promise<number> {
  const created = await post(admin, "/api/admin/questions", {
    topic_id: topicId,
    concept: { title: body.concept, summary: "" },
    format: body.format,
    mastery_level: body.mastery_level,
    level: body.level,
    content: body.content,
  });
  await post(admin, `/api/admin/questions/${created.id}/publish`);
  return created.id as number;
}

/**
 * Flashcards are level "easy", mcq questions are level "hard" and one
 * short_answer is level "medium", so a test can pick one format with
 * /study?topic_id=<id>&level=<level>.
 */
async function seed(admin: APIRequestContext): Promise<Seed> {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const username = `e2e-${suffix}`;
  const password = "e2e-pass-12345";
  await post(admin, "/api/admin/users", { username, password, role: "user" });

  const topic = await post(admin, "/api/admin/topics", { name: `E2E ${suffix}` });
  for (const n of [1, 2]) {
    await createQuestion(admin, topic.id, {
      concept: `E2E thẻ ${n} ${suffix}`,
      format: "flashcard",
      mastery_level: 1,
      level: "easy",
      content: { front: `E2E thẻ ${n} ${suffix}`, back: `Mặt sau ${n}` },
    });
  }
  for (const n of [1, 2]) {
    await createQuestion(admin, topic.id, {
      concept: `E2E câu ${n} ${suffix}`,
      format: "mcq",
      mastery_level: 2,
      level: "hard",
      content: {
        prompt: `E2E câu ${n} ${suffix}`,
        options: [RIGHT, WRONG],
        answer: RIGHT,
        explanation: "Giải thích",
      },
    });
  }
  await createQuestion(admin, topic.id, {
    concept: `E2E tự luận ${suffix}`,
    format: "short_answer",
    mastery_level: 3,
    level: "medium",
    content: {
      prompt: `E2E tự luận ${suffix}`,
      reference_answer: `Đáp án tham chiếu ${suffix}`,
      key_points: ["Ý một", "Ý hai"],
      explanation: "",
    },
  });

  const examTitle = `E2E đề ${suffix}`;
  const exam = await post(admin, "/api/admin/exams", {
    title: examTitle,
    build_config: [{ topic_id: topic.id, level: "hard", count: 2 }],
    prefer_weak: false,
  });
  await post(admin, `/api/admin/exams/${exam.id}/publish`);

  return { username, password, topicId: topic.id, examTitle };
}

export const test = base.extend<{ seed: Seed }, { admin: APIRequestContext }>({
  // Worker-scoped: one admin login for the whole run, because /api/auth/login
  // is rate limited at nginx (10 per minute, burst 5).
  admin: [
    async ({ playwright: _unused }, use, workerInfo) => {
      const baseURL = workerInfo.project.use.baseURL;
      const user = process.env.E2E_ADMIN_USER;
      const password = process.env.E2E_ADMIN_PASSWORD;
      if (!baseURL) throw new Error("baseURL is not set");
      if (!user || !password) {
        throw new Error("Set E2E_ADMIN_USER and E2E_ADMIN_PASSWORD (an existing admin account)");
      }
      const api = await request.newContext({
        baseURL,
        // The API only accepts writes whose Origin equals QUIZZ_APP_ORIGIN.
        extraHTTPHeaders: { Origin: new URL(baseURL).origin },
      });
      await post(api, "/api/auth/login", { username: user, password });
      await use(api);
      await api.dispose();
    },
    { scope: "worker" },
  ],
  seed: async ({ admin }, use) => {
    await use(await seed(admin));
  },
});

export { expect };

export async function signIn(page: Page, seed: Seed): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Tên đăng nhập").fill(seed.username);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(seed.password);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByRole("navigation", { name: "Điều hướng chính" })).toBeVisible();
  await expect(page.getByTestId("due-today")).toBeVisible();
}

/** A one-page PDF with a real text layer, so the API's text extraction finds the sentence. */
export function samplePdf(text: string): Buffer {
  const stream = `BT /F1 14 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

export async function signInAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Tên đăng nhập").fill(process.env.E2E_ADMIN_USER ?? "");
  await page.getByLabel("Mật khẩu", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD ?? "");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByTestId("due-today")).toBeVisible();
}
