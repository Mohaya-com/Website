import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { mockBackend, setLang, signIn, type MockRole } from "./mock-backend";

// WCAG 2.1/2.2 A + AA automated checks (axe-core). Automated checks catch only part of the issues;
// screen-reader and keyboard testing on real devices is still required (see docs/TEST-PLAN.md).
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function scan(page: import("@playwright/test").Page) {
  await page.waitForLoadState("networkidle");
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`);
}

test.beforeEach(({}, info) => {
  // Contrast and naming don't depend on the viewport much; two sizes keep the suite fast.
  test.skip(!["mobile-320", "desktop-1440"].includes(info.project.name), "a11y scan runs on two viewports");
});

for (const lang of ["ar", "en"] as const) {
  for (const path of ["/", "/login", "/register", "/privacy"]) {
    test(`public ${path} (${lang}) has no axe violations`, async ({ page }) => {
      await setLang(page, lang);
      await mockBackend(page);
      await page.goto(path);
      expect(await scan(page)).toEqual([]);
    });
  }

  const roles: [MockRole, string[]][] = [
    ["RESIDENT", ["/resident", "/resident/visitors/new", "/resident/requests/new", "/resident/profile"]],
    ["SECURITY_GUARD", ["/guard", "/guard/visitor", "/guard/delivery"]],
    ["ADMIN", ["/admin", "/admin/settings"]],
  ];
  for (const [role, paths] of roles) {
    for (const path of paths) {
      test(`${role.toLowerCase()} ${path} (${lang}) has no axe violations`, async ({ page }) => {
        await signIn(page, role, lang);
        await mockBackend(page, { role });
        await page.goto(path);
        await expect(page.locator("main")).toBeVisible();
        expect(await scan(page)).toEqual([]);
      });
    }
  }
}
