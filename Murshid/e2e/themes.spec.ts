import { expect, test, type Page } from "@playwright/test";
import { DEMO, expectAccessible, signIn } from "./helpers";

/**
 * The two looks (ADR 0030). The phase specs run in the classic look, the default; this spec runs
 * the accessibility checks again in the motion look, and checks that the switcher saves the
 * choice to the account.
 */

const THEME_COOKIE = "TIRYAQ_THEME";

async function useTheme(page: Page, theme: "classic" | "motion") {
  await page.context().addCookies([{ name: THEME_COOKIE, value: theme, url: page.url() }]);
}

/** The page itself never scrolls sideways. */
async function expectNoSideScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client + 1);
}

/** Pages a PMO may open (every section but the administration). */
const PMO_PAGES = [
  "/dashboard",
  "/my-work",
  "/frameworks",
  "/advisor",
  "/assessments",
  "/maturity",
  "/roadmaps",
  "/approvals",
  "/tasks",
  "/tasks?view=list",
  "/tasks?view=gantt",
  "/tasks?view=calendar",
  "/evidence",
  "/team",
  "/notifications",
  "/itsm",
  "/itsm/incidents",
  "/itsm/changes",
  "/itsm/cmdb",
  "/reports",
  "/studio",
  "/inspections",
  "/simulator",
  "/regulatory",
  "/benchmark",
];
const ADMIN_PAGES = ["/dashboard", "/admin/users", "/admin/audit", "/admin/ai", "/admin/integrations", "/mfa/setup"];

async function checkPages(page: Page, paths: string[]) {
  for (const path of paths) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "motion");
    await expectAccessible(page);
  }
}

test("motion: sign-in page is accessible", async ({ page }) => {
  await page.goto("/sign-in");
  await useTheme(page, "motion");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "motion");
  await expectAccessible(page);
});

test("motion: the sections are accessible", async ({ page }) => {
  await signIn(page, `reem.alzahrani@${DEMO}`);
  await useTheme(page, "motion");
  await checkPages(page, PMO_PAGES);
});

test("motion: administration and the «More» menu are accessible", async ({ page }) => {
  await signIn(page, `fahad.alqahtani@${DEMO}`);
  await useTheme(page, "motion");
  await checkPages(page, ADMIN_PAGES);
  await page.goto("/dashboard");
  await page.getByRole("navigation", { name: "التنقل الرئيسي" }).getByRole("button", { name: "المزيد" }).click();
  await expect(page.getByRole("menuitem", { name: "سجل التدقيق" })).toBeVisible();
  // An open menu hides the rest of the page from assistive technology (as every menu here does),
  // so check the page again once it is closed.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name: "سجل التدقيق" })).toHaveCount(0);
  await expectAccessible(page);
});

test("motion: English and a phone", async ({ page }) => {
  await signIn(page, `reem.alzahrani@${DEMO}`);
  await useTheme(page, "motion");
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  try {
    await expectAccessible(page);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/dashboard", "/tasks", "/itsm/incidents"]) {
      await page.goto(path);
      await expectNoSideScroll(page);
    }
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.locator("#mobile-nav").getByRole("link", { name: "Dashboard" })).toBeVisible();
    // The panel covers the page below the header, not a sliver inside it.
    expect((await page.locator("#mobile-nav").boundingBox())?.height).toBeGreaterThan(600);
    await expectAccessible(page);
  } finally {
    // The language is saved on the account: put it back for the other tests.
    await page.goto("/dashboard");
    await page.getByRole("button", { name: "العربية" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  }
});

test("classic: the phone menu is navy and opens over the page", async ({ page }) => {
  await signIn(page, `reem.alzahrani@${DEMO}`);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "classic");
  await page.getByRole("button", { name: "فتح القائمة" }).click();
  const menu = page.locator("#mobile-nav");
  expect((await menu.boundingBox())?.height).toBeGreaterThan(600);
  await expectAccessible(page);
  // A link low in the list takes the click: nothing on the page covers the menu.
  await menu.getByRole("link", { name: "التقارير" }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(menu).toHaveCount(0);
});

test("the switcher saves the look to the account", async ({ page }) => {
  await signIn(page, `lama.alsubaie@${DEMO}`);
  await page.goto("/dashboard");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "classic");

  await page.getByRole("button", { name: /^الحساب:/ }).click();
  await page.getByRole("menuitemradio", { name: "حركة" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "motion");
  // The refresh brings the motion layout: the tab bar with «More».
  await expect(page.getByRole("button", { name: "المزيد" })).toBeVisible();

  // A new sign-in starts without cookies: the look comes from the account.
  await signIn(page, `lama.alsubaie@${DEMO}`);
  await page.goto("/dashboard");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "motion");

  await page.getByRole("button", { name: /^الحساب:/ }).click();
  await page.getByRole("menuitemradio", { name: "كلاسيكي" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "classic");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "classic");
});
