import { expect, test } from "@playwright/test";

for (const lang of ["ar", "en"] as const) {
  test(`design system renders without horizontal scroll (${lang})`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem("mohaya.lang", l), lang);
    await page.goto("/design-system");
    await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test("touch targets are at least 44px on buttons", async ({ page }) => {
  await page.goto("/design-system");
  const small = await page.evaluate(() =>
    [...document.querySelectorAll("button")]
      .map((b) => b.getBoundingClientRect())
      .filter((r) => r.width > 0 && (r.height < 44 || r.width < 44)).length,
  );
  expect(small).toBe(0);
});
