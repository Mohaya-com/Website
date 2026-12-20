import { expect, test, type Page } from "@playwright/test";
import { DEMO, expectAccessible, signIn } from "./helpers";

/**
 * Phase 5: report and differentiate (docs/DEMO.md). The Chief Compliance Officer reads the board
 * dashboard and exports the SAMA report in Arabic; the transformation office tailors the incident
 * management procedure and the CIO approves it; a mock inspection of domain 3.3 turns two gaps
 * into tasks; the simulator slips the infrastructure team by two months; a fictional circular is
 * registered, analysed and approved into tasks; the auditor filters and exports the audit trail;
 * and people without the permission are kept out. The tests create their own records, so they
 * can run again on the same seeded data.
 */
test.describe.configure({ mode: "serial" });

const CCO = `khalid.aldosari@${DEMO}`;
const CRO = `noura.alshammari@${DEMO}`;
const CIO = `abdullah.alharbi@${DEMO}`;
const PMO = `reem.alzahrani@${DEMO}`;
const AUDITOR = `hessa.aldawsari@${DEMO}`;
const EXECUTOR = `lama.alsubaie@${DEMO}`;
const stamp = Date.now();

let documentUrl = "";
let documentRef = "";
let inspectionUrl = "";
let inspectionRef = "";
let updateUrl = "";
let updateRef = "";

/** Wide views scroll inside their own region; the page itself never scrolls sideways. */
async function expectNoSideScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

/** The record's reference (DOC-0001, INS-0002, …) from the page heading. */
async function refFromHeading(page: Page, prefix: string) {
  const text = (await page.getByRole("heading", { level: 1 }).textContent()) ?? "";
  const ref = new RegExp(`${prefix}-\\d{4}`).exec(text)?.[0];
  expect(ref).toBeTruthy();
  return ref!;
}

/** Approves the inbox request whose title mentions `ref`. */
async function approve(page: Page, ref: string, english = false) {
  await page.goto("/approvals");
  const request = page.getByRole("region", { name: new RegExp(ref) });
  await expect(request).toBeVisible();
  await expectAccessible(page);
  await request.getByLabel(english ? "Comment" : "تعليق").fill(english ? "Reviewed and approved." : "راجعتُ الطلب وأعتمده.");
  await request.getByRole("button", { name: english ? "Approve" : "اعتماد" }).click();
  await expect(request).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  page.on("dialog", (dialog) => void dialog.accept());
});

test("the CCO reads the board dashboard and exports the SAMA report in Arabic", async ({ page }) => {
  await signIn(page, CCO);
  await page.goto("/reports");
  await expect(page.getByRole("heading", { level: 1, name: "التقارير ولوحة مجلس الإدارة" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /SAMA-ITGF/ }).first()).toBeVisible();
  await expect(page.getByRole("img", { name: /النضج المخطط مقابل الفعلي/ }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "إنجاز المهام" })).toBeVisible();
  await expectAccessible(page);

  const sama = page.locator('a[href^="/api/v1/reports/sama"][href*="format=xlsx"][href$="lang=ar"]').first();
  const xlsx = await page.request.get((await sama.getAttribute("href"))!);
  expect(xlsx.status()).toBe(200);
  expect(xlsx.headers()["content-type"]).toContain("spreadsheetml");
  expect(xlsx.headers()["content-disposition"]).toMatch(/compliance-sama-itgf-\d{4}-\d{2}-\d{2}-ar\.xlsx/);
  expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK");

  const pdf = page.locator('a[href^="/api/v1/reports/sama"][href*="format=pdf"][href$="lang=ar"]').first();
  const file = await page.request.get((await pdf.getAttribute("href"))!);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toContain("application/pdf");
  expect((await file.body()).subarray(0, 5).toString()).toBe("%PDF-");

  const board = await page.request.get("/api/v1/reports/board?format=xlsx&lang=en");
  expect(board.status()).toBe(200);

  // Every export is in the audit trail.
  await page.goto("/admin/audit?action=report.exported");
  await expect(page.getByText("تصدير تقرير").first()).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/reports");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoSideScroll(page);
});

test("the transformation office tailors the incident management procedure and sends it for approval", async ({ page }) => {
  await signIn(page, PMO);
  await page.goto("/studio");
  await expect(page.getByRole("heading", { level: 1, name: "استوديو القوالب" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: "إجراء إدارة حوادث تقنية المعلومات" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "إجراء إدارة حوادث تقنية المعلومات" })).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel("العنوان بالعربية").fill(`إجراء إدارة حوادث تقنية المعلومات (${stamp})`);
  await page.getByRole("button", { name: "أنشئ الوثيقة" }).click();
  await page.waitForURL(/\/studio\/documents\/[0-9a-f-]{36}$/);
  documentUrl = new URL(page.url()).pathname;
  documentRef = await refFromHeading(page, "DOC");
  // A new draft has every placeholder empty, so it can't go for approval yet.
  await expect(page.getByText(/حقول? فارغ|بقي/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "أرسل للاعتماد" })).toBeDisabled();

  await page.getByRole("button", { name: "كيّف بالذكاء الاصطناعي" }).click();
  await expect(page.getByText("اقتراح الذكاء الاصطناعي")).toBeVisible();
  await expect(page.getByRole("button", { name: "أرسل للاعتماد" })).toBeEnabled();
  await expect(page.getByText("البنك التجريبي").first()).toBeVisible();
  await expectAccessible(page);

  await page.getByRole("button", { name: "أرسل للاعتماد" }).click();
  await expect(page.getByText("قيد الاعتماد").first()).toBeVisible();
});

test("the CIO approves the procedure in English; the approved text downloads", async ({ page }) => {
  expect(documentRef).not.toBe("");
  await signIn(page, CIO);
  await approve(page, documentRef, true);
  await page.goto(documentUrl);
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();
  await expectAccessible(page);
  const docx = await page.request.get(`/api/v1/documents/${documentUrl.split("/").at(-1)}/file?format=docx&lang=ar`);
  expect(docx.status()).toBe(200);
  expect(docx.headers()["content-type"]).toContain("wordprocessingml");
  expect((await docx.body()).subarray(0, 2).toString()).toBe("PK");
});

test("a mock inspection of domain 3.3 is scored and two gaps go for approval as tasks", async ({ page }) => {
  await signIn(page, PMO);
  await page.goto("/inspections");
  await expect(page.getByRole("heading", { level: 1, name: "تفتيش ساما التجريبي" })).toBeVisible();
  await expectAccessible(page);
  const scope = page.getByLabel("النطاق");
  const value = await scope.locator("option", { hasText: /^3\.3/ }).getAttribute("value");
  await scope.selectOption(value!);
  await page.getByRole("button", { name: "ابدأ التفتيش" }).click();
  await page.waitForURL(/\/inspections\/[0-9a-f-]{36}$/);
  inspectionUrl = new URL(page.url()).pathname;
  inspectionRef = await refFromHeading(page, "INS");
  await expect(page.getByText("طلب دليل").first()).toBeVisible();
  await expectAccessible(page);

  // One answer, then score: the rest count as missing and become gaps.
  await page.getByLabel("إجابتك").first().fill("نراجع سجل الحوادث أسبوعيًا ونرفع تقريرًا شهريًا إلى لجنة توجيه تقنية المعلومات.");
  await page.getByRole("button", { name: "احفظ الإجابة" }).first().click();
  await expect(page.getByText("حُفظت.").first()).toBeVisible();
  await page.getByRole("button", { name: "قيّم التفتيش" }).click();
  await expect(page.getByRole("heading", { name: "ملاحظات المفتش" })).toBeVisible();
  const choose = page.getByRole("group", { name: "الفجوات التي تتحول إلى مهام" });
  await choose.getByRole("checkbox").nth(0).check();
  await choose.getByRole("checkbox").nth(1).check();
  await page.getByRole("button", { name: "أرسلها للاعتماد كمهام" }).click();
  await expect(page.getByText("بانتظار الاعتماد")).toHaveCount(2);
  await expectAccessible(page);
});

test("the CCO approves the inspection gaps; two tasks are created", async ({ page }) => {
  expect(inspectionRef).not.toBe("");
  await signIn(page, CCO);
  await approve(page, inspectionRef);
  await page.goto(inspectionUrl);
  await expect(page.getByText("أُنشئت مهمة")).toHaveCount(2);
  await expect(page.getByRole("link", { name: /^T-\d{4}$/ })).toHaveCount(2);
});

test("the simulator slips the infrastructure team by two months", async ({ page }) => {
  await signIn(page, PMO);
  await page.goto("/simulator");
  await expect(page.getByRole("heading", { level: 1, name: "محاكي السيناريوهات" })).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel("الفريق أو الإدارة").selectOption({ label: "فريق البنية التحتية" });
  await page.getByLabel("الأشهر").fill("2");
  await page.getByRole("button", { name: "حاكِ التأخير" }).click();
  await expect(page.getByRole("heading", { name: "لو تأخر فريق البنية التحتية شهرين" })).toBeVisible();
  await expect(page.getByText(/ما زال يلتزم بالموعد النهائي|يفوّت الموعد النهائي/)).toBeVisible();
  await expect(page.getByText("النضج عند الموعد النهائي")).toBeVisible();
  await expectAccessible(page);

  const tasks = page.getByRole("group", { name: "المهام المفتوحة" }).getByRole("checkbox");
  for (const i of [0, 1, 2]) await tasks.nth(i).check();
  await page.getByRole("button", { name: "حاكِ الإنجاز" }).click();
  await expect(page.getByText("المستوى بعد")).toBeVisible();
  await expectAccessible(page);

  await page.goto("/simulator/cross-impact");
  await expect(page.getByRole("heading", { level: 1, name: "الأثر عبر الأطر" })).toBeVisible();
  await expectAccessible(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/simulator");
  await expectNoSideScroll(page);
});

test("the CCO registers a fictional circular, decides its impacts and sends them for approval", async ({ page }) => {
  await signIn(page, CCO);
  await page.goto("/regulatory");
  await expect(page.getByRole("heading", { level: 1, name: "الرصد التنظيمي" })).toBeVisible();
  await expectAccessible(page);
  await page.getByText("تحديث جديد").click();
  // Fictional from the issuer down: nothing here may read as a real circular.
  await page.getByRole("textbox", { name: "جهة الإصدار", exact: true }).fill("جهة رقابية افتراضية (للاختبار)");
  await page.getByLabel("الرقم المرجعي").fill(`DEMO-${stamp}`);
  await page.getByLabel("العنوان بالعربية").fill(`تعميم افتراضي للاختبار: إدارة الحوادث (${stamp})`);
  await page.getByLabel("العنوان بالإنجليزية").fill(`Fictional test circular: incident management (${stamp})`);
  await page.getByLabel("الملخص بالعربية").fill("تعميم مختلق للاختبار فقط: يفترض إبلاغ الحوادث الكبرى خلال ساعتين ومراجعتها بعد الحادثة خلال أسبوع.");
  await page.getByLabel("تاريخ الإصدار").fill("2026-12-01");
  await page.getByRole("button", { name: "سجّل" }).click();
  await page.waitForURL(/\/regulatory\/[0-9a-f-]{36}$/);
  updateUrl = new URL(page.url()).pathname;
  updateRef = await refFromHeading(page, "REG");
  await expect(page.getByText("نص عمل").first()).toBeVisible();

  await page.getByRole("button", { name: "حلّل بالذكاء الاصطناعي" }).click();
  const accept = page.getByRole("button", { name: /^اقبل/ });
  await expect(accept.first()).toBeVisible();
  for (let left = await accept.count(); left > 0; left--) {
    await accept.first().click();
    await expect(accept).toHaveCount(left - 1);
  }
  await expectAccessible(page);
  await page.getByRole("button", { name: "أرسل للاعتماد" }).click();
  await expect(page.getByText("قيد الاعتماد").first()).toBeVisible();
});

test("another compliance officer approves the impact; the tasks are created", async ({ page }) => {
  expect(updateRef).not.toBe("");
  await signIn(page, CRO);
  await approve(page, updateRef);
  await page.goto(updateUrl);
  await expect(page.getByText("معتمد").first()).toBeVisible();
  await expect(page.getByText("المهام المنشأة:").first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^T-\d{4}$/ }).first()).toBeVisible();
  await expectAccessible(page);
});

test("the internal auditor filters the audit trail, opens a record's history and exports it", async ({ page }) => {
  await signIn(page, AUDITOR);
  await page.goto("/admin/audit?type=generated_document");
  await expect(page.getByRole("heading", { level: 1, name: "سجل التدقيق" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: /تاريخ السجل/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "تاريخ السجل" })).toBeVisible();
  await expectAccessible(page);

  const csv = await page.request.get("/api/v1/audit/export?format=csv&lang=ar&type=generated_document");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect([...(await csv.body()).subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  await page.goto("/admin/audit?action=audit.exported");
  await expect(page.getByText("تصدير سجل التدقيق").first()).toBeVisible();
});

test("people without the permission are kept out of the reports", async ({ page }) => {
  await signIn(page, EXECUTOR);
  for (const path of ["/reports", "/simulator", "/inspections", "/regulatory"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/forbidden/);
  }
  const res = await page.request.get("/api/v1/reports/board?format=xlsx&lang=ar");
  expect(res.status()).toBe(403);
});
