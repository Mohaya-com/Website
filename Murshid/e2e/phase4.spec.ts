import { expect, test, type Page } from "@playwright/test";
import { DEMO, expectAccessible, signIn } from "./helpers";

/**
 * Phase 4: IT service management (docs/DEMO.md). An employee reports a fault from the portal,
 * the service desk works and resolves it, the change manager raises a change and submits it,
 * the CIO reads the KPIs, the SLA report and an evidence package in English, and pages refuse
 * people without the permission. The tests create their own records, so they can run again on
 * the same seeded data.
 */
test.describe.configure({ mode: "serial" });

const EMPLOYEE = `lama.alsubaie@${DEMO}`;
const DESK = `mona.alhajri@${DEMO}`;
const CHANGE_MANAGER = `omar.alshehri@${DEMO}`;
const CIO = `abdullah.alharbi@${DEMO}`;
const stamp = Date.now();
const INCIDENT = `الطابعة في الدور الثالث لا تطبع (${stamp})`;
const CHANGE = `تحديث إعدادات الطابعات المركزية (${stamp})`;

let incidentUrl = "";

/** Wide views scroll inside their own region; the page itself never scrolls sideways. */
async function expectNoSideScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

/** Moves a record with the "change status" form on its page. */
async function moveTo(page: Page, status: string, extra?: () => Promise<void>) {
  await page.getByLabel("الحالة الجديدة").selectOption({ label: status });
  if (extra) await extra();
  await page.getByRole("button", { name: "تحديث الحالة" }).click();
}

test("an employee reports a fault from the self-service portal", async ({ page }) => {
  await signIn(page, EMPLOYEE);
  await page.goto("/itsm/portal");
  await expect(page.getByRole("heading", { level: 1, name: "بوابة الخدمة الذاتية" })).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel("ما المشكلة؟").fill(INCIDENT);
  await page.getByLabel("التفاصيل").fill("توقفت الطابعة عن الطباعة منذ الصباح، وتظهر رسالة خطأ في الورق.");
  await page.getByLabel("مدى الاستعجال").selectOption("2");
  await page.getByRole("button", { name: "إرسال البلاغ" }).click();
  await page.waitForURL(/\/itsm\/incidents\/[0-9a-f-]{36}$/);
  incidentUrl = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { level: 1 })).toContainText(INCIDENT);
  // Routing sends a portal report straight to the service desk's first-line group.
  await expect(page.getByText("مُسند", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("مكتب الخدمة - المستوى الأول").first()).toBeVisible();
  await expectAccessible(page);

  // The portal lists it under "my incidents"; the desk's queues stay closed to an employee.
  await page.goto("/itsm/portal");
  await expect(page.getByRole("link", { name: new RegExp(String(stamp)) })).toBeVisible();
  await page.goto("/itsm/incidents");
  await expect(page).toHaveURL(/\/forbidden/);
});

test("the service desk works the incident and resolves it; the caller sees the result", async ({ page }) => {
  expect(incidentUrl).not.toBe("");
  await signIn(page, DESK);
  await page.goto("/itsm/incidents");
  await expect(page.getByRole("link", { name: new RegExp(String(stamp)) })).toBeVisible();
  await expectAccessible(page);

  await page.goto(incidentUrl);
  await expect(page.getByRole("heading", { name: "مستوى الخدمة" })).toBeVisible();
  // Starting work on an unassigned incident assigns it to whoever starts it and stops the response clock.
  await moveTo(page, "قيد المعالجة");
  await expect(page.getByText("قيد المعالجة").first()).toBeVisible();
  await expect(page.getByLabel("الحالة الجديدة").locator("option", { hasText: "محلول" })).toHaveCount(1);
  await moveTo(page, "محلول", async () => {
    await page.getByLabel("رمز الحل").selectOption({ label: "أُصلح" });
    await page.getByLabel("وصف الحل").fill("استُبدل درج الورق وأعيد تشغيل الطابعة.");
  });
  await expect(page.getByLabel("الحالة الجديدة").locator("option", { hasText: "مغلق" })).toHaveCount(1);
  await expect(page.getByText("استُبدل درج الورق وأعيد تشغيل الطابعة.").first()).toBeVisible();
  await expectAccessible(page);

  // On a phone the incident page and the queue fit the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expectNoSideScroll(page);
  await page.goto("/itsm/incidents");
  await expectNoSideScroll(page);
  await page.setViewportSize({ width: 1280, height: 800 });

  await signIn(page, EMPLOYEE);
  await page.goto(incidentUrl);
  await expect(page.getByText("محلول").first()).toBeVisible();
  await expect(page.getByText("استُبدل درج الورق وأعيد تشغيل الطابعة.").first()).toBeVisible();
});

test("the change manager raises a normal change and submits it for assessment", async ({ page }) => {
  await signIn(page, CHANGE_MANAGER);
  await page.goto("/itsm/changes/new");
  await expect(page.getByRole("heading", { level: 1, name: "طلب تغيير جديد" })).toBeVisible();
  await page.getByRole("textbox", { name: "العنوان", exact: true }).fill(CHANGE);
  await page.getByRole("textbox", { name: "خطة التنفيذ", exact: true }).fill("تحديث ملف الإعدادات على خادم الطباعة ثم إعادة تشغيل الخدمة.");
  await page.getByRole("textbox", { name: "خطة الاختبار", exact: true }).fill("طباعة صفحة اختبار من ثلاثة أجهزة في كل دور.");
  await page.getByRole("textbox", { name: "خطة التراجع", exact: true }).fill("استعادة ملف الإعدادات السابق من النسخة الاحتياطية.");
  const start = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  await page.getByRole("textbox", { name: "بداية التنفيذ المخططة", exact: true }).fill(`${start}T22:00`);
  await page.getByRole("textbox", { name: "نهاية التنفيذ المخططة", exact: true }).fill(`${start}T23:30`);
  await page.getByRole("button", { name: "حفظ المسودة" }).click();
  await page.waitForURL(/\/itsm\/changes\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(CHANGE);
  await expect(page.getByText("مسودة").first()).toBeVisible();
  await expect(page.getByText(/مخاطر (منخفضة|متوسطة|عالية|حرجة)/).first()).toBeVisible();
  await expectAccessible(page);

  // The risk questions were left open: submitting is refused, with the reason in Arabic.
  await moveTo(page, "مُقدَّم");
  await expect(page.getByText("أجب عن جميع أسئلة تقييم المخاطر.")).toBeVisible();

  // Answer them in the edit form (the first answer of each is the lowest risk), then submit.
  const edit = page.locator("details", { has: page.getByText(/^تحرير الطلب/) });
  await edit.locator("summary").click();
  const questions = edit.locator('select[name^="risk_"]');
  await expect(questions.first()).toBeVisible();
  for (let i = 0; i < (await questions.count()); i++) await questions.nth(i).selectOption({ index: 1 });
  await edit.getByRole("button", { name: "حفظ" }).click();
  await expect(page.getByText(/الدرجة \d+ من \d+/).first()).toBeVisible();
  await moveTo(page, "مُقدَّم");
  await expect(page.getByLabel("الحالة الجديدة").locator("option", { hasText: "قيد التقييم" })).toHaveCount(1);
  await expect(page.getByText("مُقدَّم").first()).toBeVisible();

  // The CAB page lists the next meeting; the change calendar shows the schedule.
  await page.goto("/itsm/cab");
  await expectAccessible(page);
  await page.goto("/itsm/calendar");
  await expectAccessible(page);
  // A change manager whose only KPI access comes from a domain-scoped role doesn't see tenant KPIs.
  await page.goto("/itsm/kpis");
  await expect(page).toHaveURL(/\/forbidden/);
});

test("the CIO reads the KPIs, the SLA report and an evidence package in English", async ({ page }) => {
  await signIn(page, CIO);
  await page.goto("/itsm");
  await expect(page.getByRole("heading", { level: 1, name: "IT service management" })).toBeVisible();
  await expectAccessible(page);

  await page.goto("/itsm/kpis");
  await expect(page.getByRole("heading", { level: 1, name: "KPIs and evidence packages" })).toBeVisible();
  await expect(page.getByText("Incidents resolved within SLA").first()).toBeVisible();
  await expect(page.getByText("Change success rate").first()).toBeVisible();
  await expectAccessible(page);

  // Last month's packages were generated by the seed: download one and check what comes back.
  const last = new Date();
  last.setUTCDate(1);
  last.setUTCMonth(last.getUTCMonth() - 1);
  const month = last.toISOString().slice(0, 7);
  await page.goto(`/itsm/kpis?month=${month}`);
  const pdf = page.locator('a[href^="/api/v1/itsm/packages/"][href$="/pdf"]').first();
  await expect(pdf).toBeVisible();
  const res = await page.request.get((await pdf.getAttribute("href"))!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("application/pdf");
  expect((await res.body()).subarray(0, 5).toString()).toBe("%PDF-");

  await page.goto(`/itsm/sla?month=${month}`);
  await expect(page.getByRole("heading", { level: 1, name: "Service levels" })).toBeVisible();
  await expectAccessible(page);
  const xlsx = await page.request.get(`/api/v1/itsm/sla-report?month=${month}&locale=en`);
  expect(xlsx.status()).toBe(200);
  expect(xlsx.headers()["content-type"]).toContain("spreadsheetml");
  expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK");

  for (const path of ["/itsm/incidents", "/itsm/changes", "/itsm/problems", "/itsm/cmdb"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectAccessible(page);
  }
});
