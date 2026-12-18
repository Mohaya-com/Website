import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { base32Encode, totp } from "../packages/core/src/auth/totp";

export const PASSWORD = process.env.SEED_PASSWORD ?? "";
export const DEMO = "demobank.example";

/** Signs in with email and password, and with the seeded TOTP secret when the account asks for it. */
export async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/sign-in");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.getByRole("button", { name: /^(تسجيل الدخول|Sign in)$/ }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
  if (new URL(page.url()).pathname === "/mfa") {
    const secret = process.env.SEED_TOTP_SECRET;
    if (!secret) throw new Error("This account uses TOTP: set SEED_TOTP_SECRET and re-seed.");
    await page.locator('input[name="code"]').fill(totp(base32Encode(secret)));
    await page.getByRole("button", { name: /^(تحقق|Verify)$/ }).click();
    await page.waitForURL((url) => url.pathname !== "/mfa");
  }
}

/** Fails on serious or critical axe violations (WCAG 2.1 A/AA). */
export async function expectAccessible(page: Page) {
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
