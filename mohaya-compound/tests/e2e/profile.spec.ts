import { expect, test } from "@playwright/test";
import { horizontalOverflow, mockBackend, setLang, signIn, type MockCall } from "./mock-backend";

const fnCalls = (calls: MockCall[]) => calls.filter((c) => c.path === "/functions/v1/change-password");

async function fill(page: import("@playwright/test").Page, current: string, next: string, confirm = next) {
  await page.getByRole("textbox", { name: "Current password", exact: true }).fill(current);
  await page.getByRole("textbox", { name: "New password", exact: true }).fill(next);
  await page.getByRole("textbox", { name: "Confirm new password", exact: true }).fill(confirm);
  await page.getByRole("button", { name: "Save new password" }).click();
}

test.describe("resident profile", () => {
  test("shows the resident's details without editing, and links to the privacy policy", async ({ page }) => {
    await signIn(page, "RESIDENT");
    await mockBackend(page, { role: "RESIDENT" });
    await page.goto("/resident/profile");
    await expect(page.getByRole("heading", { name: "My details" })).toBeVisible();
    await expect(page.getByText("Resident · Villa 12")).toBeVisible();
    await expect(page.getByText("Not provided").first()).toBeVisible();
    await expect(page.getByText("contact the compound management office", { exact: false })).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await page.getByRole("link", { name: /Privacy policy/ }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible();
  });

  test("password change: validates on the device, then shows success only after the server confirms", async ({ page }) => {
    await signIn(page, "RESIDENT");
    const calls = await mockBackend(page, { role: "RESIDENT", functions: { "change-password": { status: 200, json: { ok: true } } } });
    await page.goto("/resident/profile");
    await fill(page, "Mohaya!2026", "short1");
    await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
    await fill(page, "Mohaya!2026", "NewSynthetic2027", "NewSynthetic2028");
    await expect(page.getByText("The new passwords don't match.")).toBeVisible();
    expect(fnCalls(calls)).toHaveLength(0);

    await fill(page, "Mohaya!2026", "NewSynthetic2027");
    await expect(page.getByText("Your password has been changed.")).toBeVisible();
    expect(fnCalls(calls).at(-1)?.body).toEqual({ currentPassword: "Mohaya!2026", newPassword: "NewSynthetic2027" });
    await expect(page.getByRole("textbox", { name: "Current password", exact: true })).toHaveValue("");
  });

  test("wrong current password is shown on that field and nothing reports success", async ({ page }) => {
    await signIn(page, "RESIDENT");
    await mockBackend(page, { role: "RESIDENT", functions: { "change-password": { status: 400, json: { error: "WRONG_PASSWORD" } } } });
    await page.goto("/resident/profile");
    await fill(page, "Wrong2026x", "NewSynthetic2027");
    await expect(page.getByText("The current password is not correct.")).toBeVisible();
    await expect(page.getByText("Your password has been changed.")).toHaveCount(0);
  });

  test("rate limit message", async ({ page }) => {
    await signIn(page, "RESIDENT");
    await mockBackend(page, { role: "RESIDENT", functions: { "change-password": { status: 429, json: { error: "RATE_LIMITED" } } } });
    await page.goto("/resident/profile");
    await fill(page, "Mohaya!2026", "NewSynthetic2027");
    await expect(page.getByText("Too many attempts", { exact: false })).toBeVisible();
  });

  test("choosing a language switches the app and saves it on the account", async ({ page }) => {
    await signIn(page, "RESIDENT");
    const calls = await mockBackend(page, { role: "RESIDENT", rpc: { set_preferred_language: null } });
    await page.goto("/resident/profile");
    await page.getByRole("button", { name: "العربية", exact: true }).click();
    await expect(page.getByRole("heading", { name: "بياناتي" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect.poll(() => calls.filter((c) => c.path.endsWith("/rpc/set_preferred_language")).at(-1)?.body).toEqual({ p_lang: "ar" });
  });
});

test.describe("privacy policy", () => {
  for (const lang of ["ar", "en"] as const) {
    test(`is public, marked as a draft, and has all sections (${lang})`, async ({ page }) => {
      await setLang(page, lang);
      await mockBackend(page);
      await page.goto("/privacy");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(lang === "ar" ? "سياسة الخصوصية" : "Privacy policy");
      await expect(page.getByText(lang === "ar" ? "مسودة قيد المراجعة القانونية" : "Draft for legal review")).toBeVisible();
      await expect(page.getByRole("heading", { level: 2 })).toHaveCount(8);
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  test("home footer link opens it", async ({ page }) => {
    await setLang(page, "en");
    await mockBackend(page);
    await page.goto("/");
    await page.getByRole("link", { name: "Privacy and data protection" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
  });
});
