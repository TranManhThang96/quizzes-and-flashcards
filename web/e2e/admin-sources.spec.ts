import { expect, samplePdf, signInAsAdmin, test } from "./fixtures";

const SENTENCE = "Compound interest is interest on interest.";

test("admin creates a text source, starts a job and sees its status", async ({ page, seed }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/sources");
  await expect(page.getByRole("heading", { name: "Nguồn và sinh nội dung" })).toBeVisible();

  await page.getByLabel("Văn bản nguồn").fill(`${SENTENCE} Lãi kép là lãi tính trên lãi.`);
  await page.getByRole("button", { name: "Tạo nguồn" }).click();
  await expect(page.getByText(/Sinh nội dung từ nguồn #\d+/)).toBeVisible();

  await page.getByLabel("Chủ đề").selectOption(String(seed.topicId));
  await page.getByRole("button", { name: "Tạo job" }).click();

  // Whether the job succeeds depends on the worker and the LLM gateway, which this smoke
  // test does not require. It only proves the job was accepted and its status is shown;
  // the 2 s polling rule is covered by the Vitest cases for jobs.ts.
  await expect(page.getByTestId("job-status")).toHaveText(/^(Đang chờ|Đang chạy|Xong|Lỗi)/, {
    timeout: 15_000,
  });
});

test("admin uploads a PDF as multipart field `file` and sees the extracted preview", async ({
  page,
}) => {
  await signInAsAdmin(page);
  await page.goto("/admin/sources");

  await page.getByRole("tab", { name: "Tải PDF" }).click();
  await page.getByLabel("Tệp PDF").setInputFiles({
    name: "bai-hoc.pdf",
    mimeType: "application/pdf",
    buffer: samplePdf(SENTENCE),
  });
  await page.getByRole("button", { name: "Tạo nguồn" }).click();

  // The preview comes from the server's text extraction, so it proves the upload worked
  // end to end (any field name other than `file` is a 422).
  await expect(page.getByText(/Sinh nội dung từ nguồn #\d+/)).toBeVisible();
  await expect(page.getByText(SENTENCE).first()).toBeVisible();
});
