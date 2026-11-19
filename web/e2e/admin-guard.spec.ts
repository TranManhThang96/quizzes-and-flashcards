import { expect, signIn, test } from "./fixtures";

test("a normal user does not see admin UI, and the server refuses admin routes anyway", async ({
  page,
  seed,
}) => {
  await signIn(page, seed);
  await expect(page.getByRole("link", { name: "Quản trị" })).toHaveCount(0);

  await page.goto("/admin");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("due-today")).toBeVisible();

  // Hiding the UI is a convenience; the API is the authority.
  expect((await page.request.get("/api/admin/users")).status()).toBe(403);
});
