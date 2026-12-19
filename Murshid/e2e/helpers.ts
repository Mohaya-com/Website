import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { base32Encode, totp } from "../packages/core/src/auth/totp";

export const PASSWORD = process.env.SEED_PASSWORD ?? "";
export const DEMO = "demobank.example";

const RATE_LIMITED = /طلبات كثيرة|Too many requests/;

/**
 * Clicks a submit button and waits until the page leaves `path`. Sign-in and TOTP are rate
 * limited (10 a minute per IP), which a full e2e run can exceed: when the page says so, wait for
 * the window to pass and try again rather than switching the protection off.
 */
async function submitAndLeave(page: Page, path: string, submit: () => Promise<void>) {
  for (let attempt = 0; ; attempt++) {
    await submit();
    const left = page
      .waitForURL((url) => url.pathname !== path, { timeout: 30_000 })
      .then(() => "left" as const)
      .catch(() => "stuck" as const);
    const limited = page
      .getByText(RATE_LIMITED)
      .waitFor({ timeout: 30_000 })
      .then(() => "limited" as const)
      .catch(() => "stuck" as const);
    const outcome = await Promise.race([left, limited]);
    if (outcome === "left") return;
    if (outcome === "stuck" || attempt >= 2) throw new Error(`Could not get past ${path} (${outcome})`);
    await page.waitForTimeout(61_000);
    await page.reload();
  }
}

/** Signs in with email and password, and with the seeded TOTP secret when the account asks for it. */
export async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/sign-in");
  await submitAndLeave(page, "/sign-in", async () => {
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(PASSWORD);
    await page.getByRole("button", { name: /^(تسجيل الدخول|Sign in)$/ }).click();
  });
  if (new URL(page.url()).pathname === "/mfa") {
    const secret = process.env.SEED_TOTP_SECRET;
    if (!secret) throw new Error("This account uses TOTP: set SEED_TOTP_SECRET and re-seed.");
    await submitAndLeave(page, "/mfa", async () => {
      await page.locator('input[name="code"]').fill(totp(base32Encode(secret)));
      await page.getByRole("button", { name: /^(تحقق|Verify)$/ }).click();
    });
  }
}

/** Signs in a member of several tenants and picks one on the tenant chooser. */
export async function signInTo(page: Page, email: string, tenantName: RegExp) {
  await signIn(page, email);
  await page.goto("/select-tenant");
  await page.getByRole("button", { name: tenantName }).click();
  await page.waitForURL((url) => url.pathname !== "/select-tenant");
}

/** Fails on serious or critical axe violations (WCAG 2.1 A/AA). */
export async function expectAccessible(page: Page) {
  // After a client-side navigation Next.js streams the new <title> in; let it arrive first.
  await expect(page).toHaveTitle(/\S/);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(
    serious.map(
      (v) =>
        `${v.id}: ${v.help} (${v.nodes
          .map((n) => n.target.join(" "))
          .slice(0, 3)
          .join(", ")})`,
    ),
  ).toEqual([]);
}
