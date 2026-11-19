import { expect, signIn, test } from "./fixtures";

// The wrong-password step counts as one failed login for this IP. Five in 15
// minutes lock every login from it (see docs/architecture/deploy.md, "Mở khóa đăng nhập").

test("a signed-out visitor is sent to /login, then back to the page after signing in", async ({
  page,
  seed,
}) => {
  await page.goto("/study");
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel("Tên đăng nhập").fill(seed.username);
  await page.getByLabel("Mật khẩu", { exact: true }).fill("sai-mat-khau-1");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByRole("alert")).toHaveText("Sai tên đăng nhập hoặc mật khẩu.");

  await page.getByLabel("Mật khẩu", { exact: true }).fill(seed.password);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page).toHaveURL(/\/study$/);
  await expect(page.getByRole("navigation", { name: "Điều hướng chính" })).toBeVisible();
});

test("logout ends the session on the server", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.locator('summary[aria-label="Tài khoản"]').click();
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login$/);

  expect((await page.request.get("/api/auth/me")).status()).toBe(401);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});
