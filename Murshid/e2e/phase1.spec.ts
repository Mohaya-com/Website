import { expect, test } from "@playwright/test";
import { DEMO, expectAccessible, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

test("signed-out visitors are sent to sign-in, and the health endpoints answer", async ({
  page,
  request,
}) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expectAccessible(page);
  expect((await request.get("/api/health/live")).status()).toBe(200);
  const ready = await request.get("/api/health/ready");
  expect(ready.status()).toBe(200);
  expect((await ready.json()).checks.database.status).toBe("ok");
  const me = await request.get("/api/v1/me");
  expect(me.status()).toBe(401);
  expect(me.headers()["x-request-id"]).toBeTruthy();
});

test("Tenant Admin signs in with TOTP and gets the Arabic, right-to-left interface", async ({ page }) => {
  await signIn(page, `fahad.alqahtani@${DEMO}`);
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1, name: /^(صباح|مساء) الخير،\s*فهد$/ })).toBeVisible();
  await expect(page.getByText("البنك التجريبي").first()).toBeVisible();
  await expectAccessible(page);
});

test("CIO signs in in English and browses ITGF 3.3 → 3.3.8 with its Level 3 criteria", async ({ page }) => {
  await signIn(page, `abdullah.alharbi@${DEMO}`);
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await page.getByRole("link", { name: "Frameworks" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Frameworks" })).toBeVisible();
  await expectAccessible(page);
  await page
    .getByRole("link", { name: /IT Governance Framework/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("IT Governance Framework");
  await expect(page.getByText("IT Operations Management")).toBeVisible();
  const control = page.locator("details", { has: page.locator("summary", { hasText: "3.3.8" }) }).first();
  await control.locator("summary").first().click();
  await expect(control.getByText("IT Incident Management").first()).toBeVisible();
  await expect(control.getByText("Requirements are pending the official text.")).toBeVisible();
  await expect(control.getByText("Formal controls are defined and implemented.")).toBeVisible();
  await expect(control.getByText("Level 3").first()).toBeVisible();
  await expect(page.getByText("Pending official text").first()).toBeVisible();
  await expectAccessible(page);
});

test("the consultant chooses a tenant at sign-in and switches to the other one", async ({ page }) => {
  await signIn(page, "layla.consultant@advisory.example");
  await expect(page).toHaveURL(/\/select-tenant/);
  await expectAccessible(page);
  await page.getByRole("button", { name: /البنك التجريبي/ }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.getByRole("button", { name: /تبديل المنشأة/ }).click();
  await page.getByRole("menuitem", { name: "شركة التمويل النموذجية" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("button", { name: /تبديل المنشأة/ })).toContainText("شركة التمويل النموذجية");
  // Isolation: the second tenant has none of Demo Bank's people.
  const me = await page.request.get("/api/v1/me");
  expect((await me.json()).data.tenant.slug).toBe("sample-finance");
});

test("an admin change and the sign-ins appear in the audit viewer", async ({ page }) => {
  await signIn(page, `fahad.alqahtani@${DEMO}`);
  await page.goto("/admin/users?q=sara.alotaibi");
  const row = page.getByRole("row", { name: /سارة العتيبي/ });
  await row.getByRole("button", { name: "إدارة الأدوار" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("إضافة دور").selectOption({ label: "مراجع" });
  await dialog.getByLabel("السبب").fill("Demo: covering the review queue during leave");
  await dialog.getByRole("button", { name: "إضافة دور" }).click();
  await expect(dialog.getByText("مراجع").first()).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/admin/audit");
  await expect(page.getByText(/تم التحقق من سلسلة التجزئة|سلسلة التجزئة سليمة/)).toBeVisible();
  await expect(page.getByText("role_assignment.insert").first()).toBeVisible();
  await expect(page.getByText("Demo: covering the review queue during leave").first()).toBeVisible();
  await expect(page.getByText("auth.sign_in", { exact: true }).first()).toBeVisible();
  await expectAccessible(page);

  await page.goto("/admin/audit?action=auth.");
  await expect(page.getByText("role_assignment.insert")).toHaveCount(0);
});

test("the internal auditor can read everything but has no edit controls", async ({ page }) => {
  await signIn(page, `hessa.aldawsari@${DEMO}`);
  await page.goto("/admin/users");
  await expect(page.getByRole("row", { name: /فهد القحطاني/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "إدارة الأدوار" })).toHaveCount(0);
  await page.goto("/admin/audit");
  await expect(page.getByText(/تم التحقق من سلسلة التجزئة|سلسلة التجزئة سليمة/)).toBeVisible();
  for (const path of ["/admin/sso", "/admin/frameworks"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/forbidden/);
    await expect(page.getByText("ليست لديك صلاحية الوصول إلى هذه الصفحة")).toBeVisible();
  }
  await expectAccessible(page);
});

test("a platform admin opens a read-only break-glass grant on Demo Bank", async ({ page }) => {
  await signIn(page, "platform.admin@murshid.example");
  await expect(page).toHaveURL(/\/platform\/tenants/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  const row = page.getByRole("row", { name: /Demo Bank/ });
  await row.locator("summary", { hasText: "Open break-glass access" }).click();
  await row.getByLabel("Reason").fill("INC-1042: investigating a reported login problem");
  await row.getByRole("button", { name: "Open break-glass access" }).click();
  await expect(row.getByText(/Grant opened/)).toBeVisible();
  await row.getByRole("button", { name: "Demo Bank" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText(/break-glass grant/).first()).toBeVisible();
  await page.goto("/admin/users");
  await expect(page.getByRole("button", { name: "Manage roles" })).toHaveCount(0);
});
