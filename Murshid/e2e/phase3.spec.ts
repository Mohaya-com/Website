import { expect, test, type Page } from "@playwright/test";
import { DEMO_BANK_PEOPLE } from "../packages/core/src/seed/data";
import { goodEvidenceText } from "../packages/core/src/seed/phase3-data";
import { DEMO, expectAccessible, signIn } from "./helpers";

/**
 * Phase 3: execute (docs/DEMO.md). The PMO creates its own tasks, so the seeded demo task stays
 * untouched and the tests can run again without a re-seed: assignment on the engine's
 * recommendation and an override with a reason, evidence with the coach, a rejection and an
 * approval that closes the task and raises the control's level, the escalation trail of a seeded
 * overdue task, notifications and the digest email.
 */
test.describe.configure({ mode: "serial" });

const PMO = `reem.alzahrani@${DEMO}`;
const MAILPIT = process.env.MAILPIT_URL ?? "http://localhost:8025";
const stamp = Date.now();
const TITLE = `مراجعة إجراءات الضابط 3.1.6 (${stamp})`;
const OVERRIDE_TITLE = `تحليل حوادث الربع للضابط 3.3.8 (${stamp})`;
const EVIDENCE_TITLE = `سجلات تشغيل الضابط 3.1.6 (${stamp})`;

/** The ITGF pack's working-text level 3 criteria, which the good evidence covers. */
const LEVEL3_CRITERIA = [
  "Formal controls are defined and implemented.",
  "Policies, standards and procedures are documented and approved.",
  "Compliance with the control is monitored.",
  "Key performance indicators are defined and measured.",
];

const handleByName = new Map(DEMO_BANK_PEOPLE.map((p) => [p.name, p.handle]));
function emailOf(name: string): string {
  const handle = handleByName.get(name.trim());
  if (!handle) throw new Error(`No seeded person named ${name}`);
  return `${handle}@${DEMO}`;
}

const isoDay = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

let taskUrl = "";
let firstEvidenceUrl = "";
let secondEvidenceUrl = "";
let executor = "";
let reviewer = "";

/** Creates a task from the form and returns to its page. */
async function createTask(page: Page, title: string, control: string, evidence: string) {
  await page.goto("/tasks/new");
  await page.getByLabel("العنوان (بالعربية)").fill(title);
  const option = page.locator('select[name="controlId"] option', { hasText: new RegExp(`\\b${control.replaceAll(".", "\\.")}\\b`) });
  await page.getByLabel("الضابط", { exact: true }).selectOption((await option.first().getAttribute("value"))!);
  await page.getByLabel("المستوى المستهدف").selectOption("3");
  await page.getByLabel("البداية").fill(isoDay(0));
  await page.getByLabel("الاستحقاق").fill(isoDay(30));
  await page.getByLabel("الأدلة المطلوبة").fill(evidence);
  await page.getByRole("button", { name: "إنشاء المهمة" }).click();
  await page.waitForURL(/\/tasks\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(title);
}

/** Uploads a text file as evidence from the form on the page and waits for the evidence record. */
async function uploadEvidence(page: Page, text: string) {
  await page.getByLabel("الملف", { exact: true }).setInputFiles({
    name: "operating-records.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(text, "utf8"),
  });
  const before = page.url();
  await page.getByRole("button", { name: "رفع وفحص" }).click();
  // A new version is uploaded from the previous version's page: wait for a different record.
  await page.waitForURL((url) => url.href !== before && /\/evidence\/[0-9a-f-]{36}$/.test(url.pathname), { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "مرشد الأدلة" })).toBeVisible();
}

/** Wide views scroll inside their own region; the page itself never scrolls sideways. */
async function expectNoSideScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

async function moveTo(page: Page, status: string) {
  await page.getByRole("button", { name: `نقل إلى: ${status}` }).click();
  await expect(page.getByRole("button", { name: `نقل إلى: ${status}` })).toHaveCount(0);
}

test("the PMO generates tasks from the approved roadmap and browses every view (Arabic)", async ({ page }) => {
  await signIn(page, PMO);
  await page.goto("/roadmaps");
  const goal = page.getByRole("region", { name: /المستوى ٣ في كل ضوابط/ });
  // An approved version if the Phase 2 tests left one; otherwise the seeded active roadmap,
  // where generating again adds only what is missing.
  const approved = goal.getByRole("listitem").filter({ hasText: "معتمدة" });
  const version = (await approved.count()) ? approved.first() : goal.getByRole("listitem").filter({ hasText: "قيد التنفيذ" }).first();
  await version.getByRole("link").first().click();
  await page.waitForURL(/\/roadmaps\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "توليد المهام" }).click();
  await expect(page.getByText(/أُنشئت [\d٠-٩]+ مهمة/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "عرض مهام هذه الخريطة" }).click();
  await expect(page.getByRole("region", { name: "مخطط زمني", exact: true })).toBeVisible();
  await expectNoSideScroll(page);
  await expectAccessible(page);

  await page.goto("/tasks");
  await expect(page.getByRole("heading", { level: 1, name: "المهام" })).toBeVisible();
  await expect(page.getByRole("region", { name: "لوحة المهام" })).toBeVisible();
  await expectNoSideScroll(page);
  await expectAccessible(page);
  await page.goto("/tasks?view=list");
  await expect(page.getByRole("table")).toBeVisible();
  await expectNoSideScroll(page);
  await expectAccessible(page);
  await page.goto("/tasks?view=calendar");
  await expect(page.getByRole("region", { name: "مواعيد الاستحقاق" })).toBeVisible();
  await expectAccessible(page);

  await page.goto("/team");
  await expect(page.getByRole("heading", { level: 1, name: "صحة الفريق" })).toBeVisible();
  await expectAccessible(page);
});

test("the PMO accepts one recommendation and overrides another with a reason (Arabic)", async ({ page }) => {
  await signIn(page, PMO);

  await createTask(page, OVERRIDE_TITLE, "3.3.8", "تقرير تحليل الحوادث الجسيمة");
  const override = page.getByRole("group", { name: "اختيار شخص آخر" });
  await override.getByLabel("الشخص", { exact: true }).selectOption({ index: 1 });
  await override.getByLabel("السبب", { exact: true }).fill("المرشح الأول مشغول بترحيل النظام المصرفي حتى نهاية الشهر.");
  await override.getByRole("button", { name: "إسناد", exact: true }).click();
  await expect(page.getByText("تم الإسناد.")).toBeVisible();
  await expect(page.getByText(/بدلًا من .+: المرشح الأول مشغول/)).toBeVisible();

  await createTask(page, TITLE, "3.1.6", "سجلات تشغيل الضابط لثلاثة أشهر");
  await expectAccessible(page);
  const accept = page.getByRole("button", { name: /^إسناد \S/ });
  executor = (await accept.textContent())!.replace(/^إسناد\s*/, "").trim();
  await accept.click();
  await expect(page.getByText("تم الإسناد.")).toBeVisible();
  await expect(page.getByText(`${executor} (قُبلت التوصية)`)).toBeVisible();
  const makeReviewer = page.getByRole("button", { name: /^تعيين مراجعًا/ }).first();
  reviewer = (await makeReviewer.textContent())!.replace(/^تعيين مراجعًا\s*/, "").trim();
  await makeReviewer.click();
  await expect(page.getByText(`${reviewer} (قُبلت التوصية)`)).toBeVisible();
  taskUrl = page.url();
});

test("the executor starts the task, uploads evidence and reads the coach's findings (Arabic)", async ({ page }) => {
  expect(taskUrl, "runs after the assignment test").not.toBe("");
  await signIn(page, emailOf(executor));
  await page.goto("/my-work");
  await expect(page.getByText(TITLE)).toBeVisible();
  await expectAccessible(page);

  await page.goto(taskUrl);
  await moveTo(page, "قيد التنفيذ");
  await page.reload();
  await page.getByLabel("العنوان", { exact: true }).fill(EVIDENCE_TITLE);
  await uploadEvidence(page, "Some notes about the control.");
  firstEvidenceUrl = page.url();
  await expect(page.getByText(/غير كافٍ|يحتاج إلى تحسين/).first()).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "تقديم للمراجعة" }).click();
  await expect(page.getByText("مقدّم", { exact: true }).first()).toBeVisible();

  await page.goto(taskUrl);
  await moveTo(page, "قيد المراجعة");
});

test("the reviewer rejects the evidence; the executor uploads a better version (Arabic)", async ({ page }) => {
  await signIn(page, emailOf(reviewer));
  await page.goto("/evidence");
  await expectAccessible(page);
  await page.goto(firstEvidenceUrl);
  await page.getByLabel("السبب", { exact: true }).fill("لا يظهر اعتماد السجل ولا الفترة التي يغطيها.");
  await page.getByRole("button", { name: "رفض" }).click();
  // The review form goes away with the decision; the status and the review entry stay.
  await expect(page.getByText("مرفوض", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/^رفضه /)).toBeVisible();

  await signIn(page, emailOf(executor));
  await page.goto(firstEvidenceUrl);
  await expect(page.getByText("مرفوض", { exact: true }).first()).toBeVisible();
  const year = new Date().getUTCFullYear();
  await uploadEvidence(
    page,
    goodEvidenceText({
      title: EVIDENCE_TITLE,
      item: TITLE,
      owner: executor,
      approver: reviewer,
      periodStart: `${year}-09-01`,
      periodEnd: isoDay(-1),
      criteria: LEVEL3_CRITERIA,
    }),
  );
  secondEvidenceUrl = page.url();
  await expect(page.getByText("كافٍ على الأرجح").first()).toBeVisible();
  await page.getByRole("button", { name: "تقديم للمراجعة" }).click();
  await expect(page.getByText("مقدّم", { exact: true }).first()).toBeVisible();
  await page.goto(taskUrl);
  await moveTo(page, "قيد المراجعة");
});

test("the reviewer approves: the task closes and the control's evidence-backed level is 3 (Arabic)", async ({ page }) => {
  await signIn(page, emailOf(reviewer));
  await page.goto(secondEvidenceUrl);
  await page.getByRole("button", { name: "اعتماد" }).click();
  await expect(page.getByText("معتمد", { exact: true }).first()).toBeVisible();

  await page.goto(taskUrl);
  await expect(page.getByText("منجزة", { exact: true }).first()).toBeVisible();
  await page.goto("/maturity");
  await page.getByRole("link", { name: /^3\.1\.6\b/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("3.1.6");
  await expect(page.getByText("المدعوم بالأدلة", { exact: true }).locator("..")).toContainText(/[3٣]/);
  await expectAccessible(page);
});

test("an overdue task shows its escalation trail; the PMO reads notifications and gets the digest (Arabic)", async ({ page, request }) => {
  await signIn(page, PMO);
  await page.goto("/tasks?view=list&overdue=1");
  await page.getByRole("row").filter({ hasText: "مصعّدة" }).first().getByRole("link").first().click();
  await page.waitForURL(/\/tasks\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "سجل التصعيد" })).toBeVisible();
  await expect(page.getByText(/المرحلة [1١]:/).first()).toBeVisible();
  await expectAccessible(page);

  await page.goto("/notifications");
  await expect(page.getByRole("heading", { level: 1, name: "الإشعارات" })).toBeVisible();
  await expectAccessible(page);

  await page.goto("/settings/notifications");
  await expect(page.getByRole("cell", { name: "إسناد مهمة إليّ", exact: true })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "حفظ الإعدادات" }).click();
  await expect(page.getByText("حُفظت.")).toBeVisible();
  await page.getByRole("button", { name: "أرسل لي ملخصي الآن" }).click();
  await expect(page.getByText("أُرسل. راجع بريدك.")).toBeVisible({ timeout: 20_000 });
  const search = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${PMO}`)}`);
  expect(search.ok()).toBe(true);
  expect((await search.json()).messages_count).toBeGreaterThan(0);
});

test("the CIO reads the executive summary and the timeline in English", async ({ page }) => {
  await signIn(page, `abdullah.alharbi@${DEMO}`);
  await expect(page.getByRole("heading", { name: "Executive summary" })).toBeVisible();
  await expect(page.getByText("Open escalations")).toBeVisible();
  await expectAccessible(page);
  await page.goto("/tasks?view=gantt");
  await expect(page.getByRole("region", { name: "Timeline", exact: true })).toBeVisible();
  await expectAccessible(page);
});
