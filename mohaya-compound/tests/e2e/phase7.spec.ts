import { expect, test } from "@playwright/test";
import { horizontalOverflow, mockBackend, signIn } from "./mock-backend";

const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const n = (id: string, event: string, params: Record<string, string>, m: number, read: boolean, link: string | null = null) =>
  ({ id, event, params, link, read_at: read ? ago(m - 1) : null, created_at: ago(m) });
const page1 = {
  items: [
    n("n1", "delivery_entered", { villa: "12" }, 3, false, "/resident/deliveries"),
    n("n2", "maintenance_scheduled", { reference: "MR-2026-00041" }, 30, false, "/resident/requests/m1"),
    n("n3", "registration_approved", {}, 60 * 24 * 3, true),
  ],
  unread: 2,
};

test.describe("notification center", () => {
  test("lists today and earlier, opens an item and marks all read", async ({ page }) => {
    await signIn(page, "RESIDENT");
    const calls = await mockBackend(page, { role: "RESIDENT", rpc: {
      my_notifications: page1, unread_notification_count: 2, mark_notifications_read: 1,
      resident_deliveries: [], my_maintenance_requests: [],
    } });
    await page.goto("/resident/notifications");
    await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Earlier" })).toBeVisible();
    await expect(page.getByText("Delivery on the way")).toBeVisible();
    await expect(page.getByText(/MR.2026.00041/)).toBeVisible();
    await expect(page.getByRole("img", { name: /unread/i })).toHaveCount(2);
    // Push is not configured in the e2e build: the in-app fallback is explained.
    await expect(page.getByRole("heading", { name: "Alerts on this device" })).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: "Mark all as read" }).click();
    await expect.poll(() => calls.some((c) => c.path.endsWith("/rpc/mark_notifications_read") && (c.body as { p_ids: unknown }).p_ids === null)).toBe(true);

    await page.getByRole("button", { name: /Delivery on the way/ }).click();
    await expect(page).toHaveURL(/\/resident\/deliveries$/);
  });

  test("empty state and bell badge", async ({ page }) => {
    await signIn(page, "ADMIN");
    await mockBackend(page, { role: "ADMIN", rpc: { my_notifications: { items: [], unread: 0 }, unread_notification_count: 4 } });
    await page.goto("/admin/notifications");
    await expect(page.getByText("No notifications yet", { exact: false })).toBeVisible();
    await expect(page.getByRole("link", { name: /Notifications/ }).first()).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});

test.describe("installable app", () => {
  test("manifest, icons and service worker are served", async ({ request }) => {
    const m = await (await request.get("/manifest.webmanifest")).json();
    expect(m).toMatchObject({ lang: "ar", dir: "rtl", display: "standalone", start_url: "/" });
    expect(m.icons.some((i: { sizes: string; purpose?: string }) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(true);
    for (const i of m.icons) expect((await request.get(i.src)).status()).toBe(200);
    const sw = await request.get("/sw.js");
    expect(sw.status()).toBe(200);
    expect(await sw.text()).not.toMatch(/ocr\/lang/); // OCR models are cached on demand, not precached
  });

  test("install prompt can be dismissed and stays dismissed", async ({ page }, info) => {
    test.skip(info.project.name === "iphone-390", "iPhone shows Home Screen steps instead (next test)");
    await signIn(page, "RESIDENT");
    await mockBackend(page, { role: "RESIDENT" });
    await page.goto("/resident");
    await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
    await page.evaluate(() => {
      const e = new Event("beforeinstallprompt") as Event & { prompt: () => Promise<void>; userChoice: Promise<unknown> };
      e.prompt = () => Promise.resolve();
      e.userChoice = Promise.resolve({ outcome: "dismissed" });
      window.dispatchEvent(e);
    });
    await expect(page.getByText("Install the Mohaya app")).toBeVisible();
    await page.getByRole("button", { name: "Not now", exact: true }).click();
    await expect(page.getByText("Install the Mohaya app")).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem("mohaya.installDismissedAt"))).toBeTruthy();
  });

  test("iPhone gets Home Screen steps only on the home screen", async ({ page }, info) => {
    test.skip(info.project.name !== "iphone-390", "iPhone only");
    await signIn(page, "RESIDENT");
    await mockBackend(page, { role: "RESIDENT", rpc: { my_maintenance_requests: [] } });
    await page.goto("/resident");
    await expect(page.getByRole("heading", { name: "Add to Home Screen" })).toBeVisible();
    await page.goto("/resident/requests");
    await expect(page.getByRole("heading", { name: "Add to Home Screen" })).toHaveCount(0);
  });

  test("offline banner opens the manual security procedure", async ({ page, context }) => {
    await signIn(page, "SECURITY_GUARD");
    await mockBackend(page, { role: "SECURITY_GUARD" });
    await page.goto("/guard");
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await page.getByRole("button", { name: "Manual procedure" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("listitem")).toHaveCount(5);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await context.setOffline(false);
  });
});

test.describe("ID scan (synthetic cards only)", () => {
  async function openNewWorker(page: import("@playwright/test").Page, capture: boolean) {
    await signIn(page, "SECURITY_GUARD");
    await mockBackend(page, { role: "SECURITY_GUARD", rpc: { search_delivery_workers: [], villa_directory: [] } });
    await page.route("http://mock.invalid/rest/v1/system_settings**", (r) =>
      r.fulfill({ json: capture ? { value: true } : null, headers: { "access-control-allow-origin": "*" } }));
    await page.goto("/guard/delivery");
    // With capture on, the scan sheet opens by itself on arrival (approved flow); without it, open the form by hand.
    if (capture) await expect(page.getByRole("dialog")).toBeVisible();
    else await page.getByRole("button", { name: "New delivery worker" }).click();
  }

  test("is hidden while identity capture is disabled", async ({ page }) => {
    await openNewWorker(page, false);
    await expect(page.getByRole("button", { name: "Scan ID card" })).toHaveCount(0);
  });

  test("reads a synthetic card on the device and fills the form after review", async ({ page }) => {
    test.setTimeout(90_000);
    await openNewWorker(page, true);
    const uploads: string[] = [];
    page.on("request", (r) => { if (r.method() !== "GET" && !r.url().includes("/ocr/") && !r.url().includes("/rpc/") && !r.url().includes("/functions/v1/delivery-worker")) uploads.push(r.url()); });
    const dialog = page.getByRole("dialog");
    await dialog.locator("input[type=file]").setInputFiles("tests/fixtures/synthetic-id-card.png");
    await expect(dialog.getByRole("heading", { name: "Check the details" })).toBeVisible({ timeout: 60_000 });
    await expect(dialog.getByLabel("Full name")).toHaveValue("Faris Demo Sample");
    await expect(dialog.getByLabel("ID number")).toHaveValue("1987654322");
    await expect(dialog.getByLabel("Expiry date")).toHaveCount(0); // only name and ID are read
    await expect(dialog.getByText("The card image was discarded and never uploaded.")).toBeVisible();
    await dialog.getByRole("button", { name: "Use these details" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByLabel("Full name")).toHaveValue("Faris Demo Sample");
    await expect(page.getByLabel("National ID or Iqama number")).toHaveValue("1987654322");
    expect(uploads).toEqual([]); // no image or upload sent anywhere (only the typed-ID lookup)
  });

  test("reads a synthetic Premium Residency card: Latin name and Arabic-Indic ID", async ({ page }) => {
    test.setTimeout(120_000);
    await openNewWorker(page, true);
    const dialog = page.getByRole("dialog");
    await dialog.locator("input[type=file]").setInputFiles("tests/fixtures/synthetic-premium-residency.png");
    await expect(dialog.getByRole("heading", { name: "Check the details" })).toBeVisible({ timeout: 90_000 });
    await expect(dialog.getByLabel("Full name")).toHaveValue(/^FARIS TAJRIBA SAMPLE NAMOOTHA/);
    await expect(dialog.getByLabel("ID number")).toHaveValue("2123456788");
  });

  test("reads a second synthetic Premium Residency card (other font, striped background, lower resolution)", async ({ page }) => {
    test.setTimeout(120_000);
    await openNewWorker(page, true);
    const dialog = page.getByRole("dialog");
    await dialog.locator("input[type=file]").setInputFiles("tests/fixtures/synthetic-premium-residency-2.png");
    await expect(dialog.getByRole("heading", { name: "Check the details" })).toBeVisible({ timeout: 90_000 });
    await expect(dialog.getByLabel("Full name")).toHaveValue("SALEM IKHTIBAR WAHMI");
    await expect(dialog.getByLabel("ID number")).toHaveValue("1963852742");
  });

  test("reads the ID number from the barcode when it is not printed as text", async ({ page }) => {
    test.setTimeout(120_000);
    await openNewWorker(page, true);
    const dialog = page.getByRole("dialog");
    await dialog.locator("input[type=file]").setInputFiles("tests/fixtures/synthetic-card-front-barcode.png");
    await expect(dialog.getByRole("heading", { name: "Check the details" })).toBeVisible({ timeout: 90_000 });
    await expect(dialog.getByLabel("ID number")).toHaveValue("2123456788");
    await expect(dialog.getByLabel("Full name")).toHaveValue("NAJM TAJRIBA SAMPLE");
  });

  test("reads the machine readable zone on the card back (check digits)", async ({ page }) => {
    test.setTimeout(120_000);
    await openNewWorker(page, true);
    const dialog = page.getByRole("dialog");
    await dialog.locator("input[type=file]").setInputFiles("tests/fixtures/synthetic-card-back-mrz.png");
    await expect(dialog.getByRole("heading", { name: "Check the details" })).toBeVisible({ timeout: 90_000 });
    await expect(dialog.getByLabel("ID number")).toHaveValue("1963852742");
    await expect(dialog.getByLabel("Full name")).toHaveValue("SALEM IKHTIBAR WAHMI");
  });

  for (const [file, id] of [["synthetic-card-front-barcode-hard.png", "2123456788"], ["synthetic-card-back-mrz-hard.png", "1963852742"]] as const) {
    test(`hard photo (tilted, blurred, glare, dark background): ${file}`, async ({ page }) => {
      test.setTimeout(120_000);
      await openNewWorker(page, true);
      const dialog = page.getByRole("dialog");
      await dialog.locator("input[type=file]").setInputFiles(`tests/fixtures/${file}`);
      await expect(dialog.getByRole("heading", { name: "Check the details" })).toBeVisible({ timeout: 90_000 });
      await expect(dialog.getByLabel("ID number")).toHaveValue(id);
    });
  }

  test("manual entry is always available", async ({ page }) => {
    await openNewWorker(page, true);
    await page.getByRole("dialog").getByRole("button", { name: "Enter manually" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByLabel("Full name")).toBeVisible();
  });
});
