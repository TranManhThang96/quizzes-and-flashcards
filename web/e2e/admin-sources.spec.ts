import { expect, samplePdf, signInAsAdmin, test } from "./fixtures";

const SENTENCE = "Compound interest is interest on interest.";

test("admin creates a text source, starts a job and sees its status", async ({ page, seed }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/sources");
  await expect(page.getByRole("heading", { name: "Nguồn & sinh" })).toBeVisible();

  await page.getByRole("button", { name: "Tạo nguồn" }).click();
  const drawer = page.getByRole("dialog", { name: "Tạo nguồn nội dung" });
  await drawer.getByLabel("Văn bản nguồn").fill(`${SENTENCE} Lãi kép là lãi tính trên lãi.`);
  await drawer.getByRole("button", { name: "Tạo nguồn" }).click();

  await expect(page.getByRole("heading", { name: /Sinh từ nguồn #\d+/ })).toBeVisible();
  const form = page.locator("section").filter({ has: page.getByRole("heading", { name: /Sinh từ nguồn/ }) });
  await form.getByLabel("Chủ đề").selectOption(String(seed.topicId));
  await form.getByRole("button", { name: "Tạo job" }).click();

  // Whether the job succeeds depends on the LLM gateway, which this smoke test does not
  // require. It only proves the job was accepted and its status is shown; the 2 s polling
  // rule is covered by the Vitest cases for jobs.ts.
  await expect(page.getByTestId("job-status").first()).toHaveText(
    /^(Đang chờ|Đang chạy|Xong|Lỗi)/,
    { timeout: 15_000 },
  );
});

test("admin uploads a PDF as multipart field `file` and sees the extracted preview", async ({
  page,
}) => {
  await signInAsAdmin(page);
  await page.goto("/admin/sources");

  await page.getByRole("button", { name: "Tạo nguồn" }).click();
  const drawer = page.getByRole("dialog", { name: "Tạo nguồn nội dung" });
  await drawer.getByRole("tab", { name: "Tải PDF" }).click();
  await drawer.getByLabel("Tệp PDF").setInputFiles({
    name: "bai-hoc.pdf",
    mimeType: "application/pdf",
    buffer: samplePdf(SENTENCE),
  });
  await drawer.getByRole("button", { name: "Tạo nguồn" }).click();

  // The preview comes from the server's text extraction, so it proves the upload worked
  // end to end (any field name other than `file` is a 422).
  await expect(page.getByRole("heading", { name: /Sinh từ nguồn #\d+/ })).toBeVisible();
  await expect(page.getByText(SENTENCE).first()).toBeVisible();
});
