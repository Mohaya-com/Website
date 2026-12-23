import { expect, test, type Locator, type Page } from "@playwright/test";
import { DEMO, expectAccessible, signIn } from "./helpers";

/**
 * The setup wizard (ADR 0031). Sample Finance is seeded with setup pending, so its Tenant Admin
 * starts in the wizard; Demo Bank is seeded as set up. The first test finishes the wizard, so the
 * spec needs a fresh seed (pnpm db:reset) to run again.
 */

const SECOND = "sample-finance.example";
const ADMIN = `admin@${SECOND}`;
const AUDITOR = `auditor@${SECOND}`;
const STEPS = ["frameworks", "teams", "documents", "gaps", "manual", "assign"];

/** The page itself never scrolls sideways. */
async function expectNoSideScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client + 1);
}

/** Picks the option whose text contains `text` (option labels carry a job title after the name). */
async function selectByText(select: Locator, text: string) {
  const value = await select.locator("option", { hasText: text }).first().getAttribute("value");
  await select.selectOption(value ?? "");
}

async function next(page: Page, step: string) {
  await page.getByRole("button", { name: "التالي" }).click();
  await expect(page).toHaveURL(new RegExp(`/setup/${step}`));
}

test("the Sample Finance admin goes through the setup wizard and lands on the dashboard", async ({ page }) => {
  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/setup\/frameworks/);
  await expect(page.getByRole("heading", { level: 1, name: "إعداد كيوبترا" })).toBeVisible();

  // «Continue later» opens the dashboard for the rest of the session.
  await page.getByRole("button", { name: "أكمل لاحقًا" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);
  await page.getByRole("link", { name: "إعداد كيوبترا" }).click();
  await expect(page).toHaveURL(/\/setup\/frameworks/);

  // Step 1: ITGF is ready; CSF is a stub, waiting for its official text.
  await expect(page.getByRole("heading", { level: 2, name: "ما الأطر التي يلتزم بها البنك؟" })).toBeVisible();
  await expect(page.getByRole("button", { name: "التالي" })).toBeDisabled();
  const card = (code: string) => page.getByRole("listitem").filter({ has: page.locator(`label[for="fw-${code}"]`) });
  await expect(card("SAMA-ITGF")).toContainText("جاهز: المجالات");
  await expect(card("SAMA-CSF")).toContainText("بانتظار النص الرسمي");
  // Any version that isn't retired can be chosen; the newest is selected.
  const version = page.getByRole("combobox", { name: /إصدار إطار حوكمة تقنية المعلومات$/ });
  await expect(version.locator("option:checked")).toContainText("(الأحدث)");
  const advice = page.getByRole("complementary", { name: "توصيات كيوبترا" });
  await expect(advice).toContainText("ابدأ بـإطار حوكمة تقنية المعلومات");
  await expect(advice).toContainText("اختر الإصدار الذي يُقيَّم البنك عليه");
  await expectAccessible(page);
  await page.locator('label[for="fw-SAMA-ITGF"]').click();
  await page.locator('label[for="fw-SAMA-CSF"]').click();
  await expect(page.getByRole("checkbox", { name: /SAMA-ITGF/ })).toBeChecked();
  await next(page, "teams");

  // Step 2: a new team for domain 3.3, chosen for it, with an owner.
  await expect(page.getByText("لا يحتوي هذا الإطار على مجالات حتى تُستورد حزمته الرسمية.")).toBeVisible();
  await expect(page.getByRole("complementary", { name: "توصيات كيوبترا" })).toContainText("لا توجد فرق بعد");
  await expectAccessible(page);
  await page.getByRole("button", { name: /فريق جديد\s?: 3\.3 / }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("فريق جديد للمجال 3.3");
  await dialog.getByLabel("الاسم بالعربية").fill("فريق عمليات التقنية");
  await dialog.getByLabel("الاسم بالإنجليزية").fill("IT Operations Team");
  await dialog.getByRole("checkbox", { name: /هيفاء النمر/ }).check();
  await selectByText(dialog.getByLabel("قائد الفريق"), "هيفاء النمر");
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "أنشئ الفريق" }).click();
  await expect(dialog).toBeHidden();
  const team33 = page.getByRole("combobox", { name: /فريق المجال 3\.3 / });
  await expect(team33.locator("option:checked")).toHaveText(/فريق عمليات التقنية/);
  await selectByText(page.getByRole("combobox", { name: /مالك المجال 3\.3 / }), "هيفاء النمر");
  await next(page, "documents");

  // Step 3, all at once: the file name names the control and the type; a file that says nothing
  // useful is left for the admin, who removes it.
  await expect(page.getByText("المتوفر أو غير المنطبق: 0 من 245")).toBeVisible();
  await expectAccessible(page);
  await page.locator('input[type="file"][multiple]').setInputFiles([
    {
      name: "3.3.8 incident management policy.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("IT Incident Management policy of Sample Finance (fictional). Approved by the IT steering committee."),
    },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Lunch menu for the week.") },
  ]);
  const files = page.getByRole("list", { name: "الملفات المراد حفظها" });
  const policy = files.getByRole("listitem").filter({ hasText: "3.3.8 incident management policy.txt" });
  await expect(policy.getByText("تطابق واضح")).toBeVisible();
  await expect(policy.getByText("من اسم الملف ونصه")).toBeVisible();
  await expect(policy.getByLabel("الضابط").locator("option:checked")).toHaveText(/^3\.3\.8/);
  await expect(policy.getByLabel("نوع المستند").locator("option:checked")).toHaveText("سياسة");
  await expect(policy.getByText("يعتمدها مجلس الإدارة أو من يفوّضه", { exact: false })).toBeVisible();
  const notes = files.getByRole("listitem").filter({ hasText: "notes.txt" });
  await expect(notes.getByText("غير واضح")).toBeVisible();
  await expectAccessible(page);
  await notes.getByRole("button", { name: "أزل notes.txt" }).click();
  await page.getByRole("button", { name: "احفظ مستندًا واحدًا" }).click();
  await expect(policy.getByText("حُفظ وأُحيل إلى المراجعة")).toBeVisible();
  await expect(page.getByText("المتوفر أو غير المنطبق: 1 من 245")).toBeVisible();

  // Domain by domain: a procedure for 3.1.1.
  await page.getByRole("link", { name: "مجالًا مجالًا" }).click();
  await expect(page).toHaveURL(/mode=domain/);
  // Per domain: what it needs; per control and document: the criteria it counts towards and guidance.
  await expect(page.getByRole("group", { name: "توصيات كيوبترا" }).first()).toContainText("لا مالك لهذا المجال بعد.");
  await page.getByText("ما المطلوب: إجراء للضابط 3.1.1").click();
  // The summary's parent is this document's own <details>, not the domain's around it.
  const procedureGuide = page.locator("summary", { hasText: "ما المطلوب: إجراء للضابط 3.1.1" }).locator("..");
  await expect(procedureGuide.getByText("المستوى 3").first()).toBeVisible();
  await expect(procedureGuide.getByText("ضوابط رسمية محددة ومطبّقة.")).toBeVisible();
  await expect(procedureGuide.getByText("الخطوات كما يُنجز العمل اليوم", { exact: false })).toBeVisible();
  await expect(procedureGuide.getByText("إرشاد كيوبترا العام، وليس نصًا رسميًا")).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel(/رفع\s?: إجراء للضابط 3\.1\.1$/).setInputFiles({
    name: "change procedure.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("IT governance procedure of Sample Finance (fictional)."),
  });
  await expect(page.getByText("المتوفر أو غير المنطبق: 2 من 245")).toBeVisible();
  await expect(page.getByLabel(/رفع\s?: إجراء للضابط 3\.1\.1$/)).toHaveCount(0);
  await next(page, "gaps");

  // Step 4: the matrix, per domain; the stub framework has no list yet.
  await expect(page.getByText("لا توجد قائمة بعد: لم يُستورد النص الرسمي لهذا الإطار.")).toBeVisible();
  await expect(page.getByText("جاهز بنسبة 1٪").first()).toBeVisible();
  const matrix = page.getByRole("table", { name: /مستندات المجال 3\.3 / });
  await expect(matrix.getByRole("row", { name: /3\.3\.8/ })).toContainText("قيد المراجعة");
  await expectAccessible(page);
  await page.getByRole("link", { name: "كل الضوابط" }).click();
  await expect(page).toHaveURL(/show=all/);
  await next(page, "manual");

  // Step 5: a link for 3.1.1's policy, and its KPI report does not apply.
  await expectAccessible(page);
  await page.getByRole("button", { name: /إدخال\s?: سياسة للضابط 3\.1\.1$/ }).click();
  const linkForm = page.getByRole("form", { name: "أدخل سياسة للضابط 3.1.1" });
  await linkForm.getByLabel("الرابط").fill("https://intranet.sample-finance.example/policies/it-governance");
  await expectAccessible(page);
  await linkForm.getByRole("button", { name: "حفظ" }).click();
  await expect(page.getByRole("button", { name: /إدخال\s?: سياسة للضابط 3\.1\.1$/ })).toHaveCount(0);
  await page.getByRole("button", { name: /إدخال\s?: تقرير مؤشرات الأداء للضابط 3\.1\.1$/ }).click();
  const exemptForm = page.getByRole("form", { name: "أدخل تقرير مؤشرات الأداء للضابط 3.1.1" });
  await exemptForm.getByLabel("ما الذي تسجّله").selectOption("exempt");
  await exemptForm.getByLabel("سبب عدم الانطباق").fill("Measured in the group-wide KPI pack, not per control.");
  await exemptForm.getByRole("button", { name: "حفظ" }).click();
  await expect(page.getByRole("button", { name: /تراجع\s?: «لا ينطبق» لـتقرير مؤشرات الأداء في الضابط 3\.1\.1$/ })).toBeVisible();
  await expect(page.getByText("Measured in the group-wide KPI pack, not per control.")).toBeVisible();
  await next(page, "assign");

  // Step 6: one task for 3.3.8, with the domain's new team and owner already filled in.
  await expectAccessible(page);
  await page.getByRole("checkbox", { name: "حدد كل الأسطر" }).uncheck();
  await page.getByRole("checkbox", { name: "حدد مهمة الضابط SAMA-ITGF 3.3.8" }).check();
  await expect(page.getByRole("combobox", { name: /فريق الضابط SAMA-ITGF 3\.3\.8$/ }).locator("option:checked")).toHaveText(
    /فريق عمليات التقنية/,
  );
  await expect(page.getByRole("combobox", { name: /مسؤول الضابط SAMA-ITGF 3\.3\.8$/ }).locator("option:checked")).toHaveText(
    "هيفاء النمر",
  );
  await page.getByRole("textbox", { name: /تاريخ استحقاق الضابط SAMA-ITGF 3\.3\.8$/ }).fill("2027-03-31");
  await page.getByRole("button", { name: "أنشئ مهمة واحدة" }).click();
  await expect(page.getByText("أُنشئت مهمة واحدة.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "حدد مهمة الضابط SAMA-ITGF 3.3.8" })).toHaveCount(0);
  await page.getByRole("button", { name: "أنهِ الإعداد وانتقل إلى لوحة المعلومات" }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  // Set up: the dashboard stays put, the task is on the board, and the wizard can be reopened.
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/tasks?view=list");
  await expect(page.getByRole("link", { name: /3\.3\.8/ }).first()).toBeVisible();
  await page.goto("/setup");
  await expect(page).toHaveURL(/\/setup\/assign/);
  await expect(page.getByText("اكتمل الإعداد.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "أكمل لاحقًا" })).toHaveCount(0);
});

test("the wizard in English, in the motion look, on a phone", async ({ page }) => {
  await signIn(page, ADMIN);
  const site = new URL(page.url()).origin;
  await page.context().addCookies([
    { name: "NEXT_LOCALE", value: "en", url: site },
    { name: "TIRYAQ_THEME", value: "motion", url: site },
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const step of STEPS) {
    await page.goto(`/setup/${step}`);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "motion");
    await expect(page.getByRole("heading", { level: 1, name: "Set up QuPetra" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Setup steps" })).toContainText(/Step \d of 6/);
    await expectNoSideScroll(page);
    await expectAccessible(page);
  }
  await page.goto("/setup/documents?mode=domain");
  await expectNoSideScroll(page);
  await page.goto("/setup/gaps?show=all");
  await expectNoSideScroll(page);

  // The classic look, on a desktop, in English.
  await page.context().addCookies([{ name: "TIRYAQ_THEME", value: "classic", url: site }]);
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const step of STEPS) {
    await page.goto(`/setup/${step}`);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "classic");
    await expectAccessible(page);
  }
});

test("only a Tenant Admin runs the wizard, and Demo Bank is already set up", async ({ page }) => {
  await signIn(page, `fahad.alqahtani@${DEMO}`);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);

  await signIn(page, AUDITOR);
  await page.goto("/setup/frameworks");
  await expect(page).toHaveURL(/\/forbidden/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("link", { name: "إعداد كيوبترا" })).toHaveCount(0);
});
