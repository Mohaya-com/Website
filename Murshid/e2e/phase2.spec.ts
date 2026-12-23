import { expect, test } from "@playwright/test";
import { DEMO, expectAccessible, signIn, signInTo } from "./helpers";

/**
 * Phase 2: assess and plan (docs/DEMO.md). Uses the seeded Demo Bank assessment, knowledge base
 * and roadmaps, and the mock AI provider. Each run adds its own assessment and roadmap version,
 * so the tests can run again without a re-seed.
 */
test.describe.configure({ mode: "serial" });

const CONSULTANT = "layla.consultant@advisory.example";
const DEMO_BANK = /البنك التجريبي|Demo Bank/;

test("a domain owner reads the heat map, drills into 3.3.8 and asks the advisor (Arabic)", async ({ page }) => {
  await signIn(page, `saad.alghamdi@${DEMO}`);
  await page.getByRole("link", { name: "خريطة النضج" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "خريطة النضج" })).toBeVisible();
  await expect(page.getByText("32 / 35")).toBeVisible();
  await expect(page.getByRole("heading", { name: /IT Operations Management/ })).toBeVisible();
  await expectAccessible(page);

  await page.getByRole("link", { name: /^3\.3\.8\b/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("3.3.8");
  await expect(page.getByText("منى الهاجري").first()).toBeVisible();
  await expect(page.getByText("آخر تقييم مؤكَّد")).toBeVisible();
  await expectAccessible(page);

  await page.goto("/advisor");
  await page.getByLabel("سؤالك").fill("كيف ندير الحوادث الكبرى في الضابط 3.3.8؟");
  await page.getByRole("button", { name: "إرسال" }).click();
  await expect(page.getByText("مستند إلى قاعدة معرفتك")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("ملاحظات كيوبترا العملية (تجريبية)").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "[1]", exact: true }).first()).toBeVisible();
  await expectAccessible(page);
});

test("the PMO drafts a new roadmap version with the AI and submits it", async ({ page }) => {
  await signIn(page, `reem.alzahrani@${DEMO}`);
  await page.goto("/roadmaps");
  const goal = page.getByRole("region", { name: /المستوى ٣ في كل ضوابط|level 3 in every/ });
  await expect(goal).toBeVisible();
  await expectAccessible(page);
  await goal.getByRole("button", { name: /إعداد مسودة خارطة طريق|Draft a roadmap/ }).click();
  await page.waitForURL(/\/roadmaps\/[0-9a-f-]{36}$/);
  await expect(page.getByText(/مسودة|Draft/).first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: /مكاسب سريعة|Quick wins/ })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: /إرسال للاعتماد|Submit for approval/ }).click();
  await expect(page.getByText(/بانتظار الاعتماد|Awaiting approval/).first()).toBeVisible();
});

test("the consultant assesses a control with the wizard and reviews the roadmap (Arabic)", async ({ page }) => {
  await signInTo(page, CONSULTANT, DEMO_BANK);
  await page.goto("/assessments");
  await expect(page.getByRole("link", { name: /التقييم الأساسي/ })).toBeVisible();

  const title = `تقييم المخاطر التجريبي ${Date.now()}`;
  await page.getByLabel("العنوان (بالعربية)").fill(title);
  await page.getByRole("checkbox", { name: /3\.2/ }).check();
  await page.getByRole("button", { name: "إنشاء التقييم" }).click();
  await page.waitForURL(/\/assessments\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();

  await page.getByRole("link", { name: /^3\.2\.1\b/ }).click();
  await page.waitForURL(/\/controls\//);
  await page.getByRole("button", { name: "توليد الأسئلة" }).click();
  const questions = page.locator("li fieldset");
  await expect(questions).toHaveCount(6);
  // Levels 1 and 2 in place; none of the level 3 criteria yet: the suggestion is level 2.
  await questions.nth(0).getByRole("radio", { name: "نعم", exact: true }).check();
  await questions.nth(1).getByRole("radio", { name: "نعم", exact: true }).check();
  for (const i of [2, 3, 4, 5]) await questions.nth(i).getByRole("radio", { name: "لا", exact: true }).check();
  await questions.nth(0).getByLabel("ملاحظة السؤال 1").fill("مراجعة ربع سنوية لسجل المخاطر.");
  await page.getByRole("button", { name: "حفظ الإجابات" }).click();
  await expect(page.getByText("حُفظت الإجابات.")).toBeVisible();
  await page.getByRole("button", { name: "اقتراح مستوى" }).click();
  await expect(page.getByText("مسودة آلية").first()).toBeVisible();
  await expect(page.getByText("المستوى ٢").first()).toBeVisible();
  await expectAccessible(page);

  await page.getByLabel("المستوى", { exact: true }).selectOption("2");
  await page.getByLabel("المبررات").fill("المالك محدد والممارسة متكررة؛ لم يُوثَّق الإجراء رسمياً بعد.");
  await page.getByRole("button", { name: "تأكيد المستوى" }).click();
  await expect(page.getByText(/أُكِّد عند/)).toBeVisible();

  await page.goto("/approvals");
  const request = page.getByRole("region", { name: /المستوى ٣ في كل ضوابط/ });
  await expect(request).toBeVisible();
  await expectAccessible(page);
  await request.getByRole("button", { name: "اعتماد" }).click();
  await expect(request).toHaveCount(0);
});

test("the CIO approves the roadmap in English; it supersedes the previous version", async ({ page }) => {
  await signIn(page, `abdullah.alharbi@${DEMO}`);
  await expect(page.getByText(/requests? waits? for your decision/)).toBeVisible();
  await page.getByRole("link", { name: "Approvals" }).first().click();
  const request = page.getByRole("region", { name: /Reach level 3 in every/ });
  await expect(request.getByText("Consultant review")).toBeVisible();
  await request.getByLabel("Comment").fill("Approved. Start with the foundations phase.");
  await request.getByRole("button", { name: "Approve" }).click();
  await expect(request).toHaveCount(0);

  await page.goto("/roadmaps");
  const goal = page.getByRole("region", { name: /Reach level 3 in every/ });
  await expect(goal.getByText("Approved", { exact: true })).toHaveCount(1);
  await expect(goal.getByText("Superseded", { exact: true }).first()).toBeVisible();
  await expectAccessible(page);
  await goal.getByRole("listitem").filter({ hasText: "Approved" }).getByRole("link").click();
  await expect(page.getByText("Approved").first()).toBeVisible();
  await expect(page.getByText("Approved. Start with the foundations phase.")).toBeVisible();
  await expectAccessible(page);
});

test("the Tenant Admin reviews the knowledge base and AI settings (Arabic)", async ({ page }) => {
  await signIn(page, `fahad.alqahtani@${DEMO}`);
  await page.goto("/admin/knowledge");
  await page.getByRole("link", { name: "ملاحظات كيوبترا العملية (تجريبية)" }).click();
  await expect(page.getByText("داخلي").first()).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: /\(English\)/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /QuPetra practice notes: ITGF/ })).toBeVisible();
  await expect(page.getByLabel("وسوم الضوابط للمقطع 5")).toHaveValue("SAMA-ITGF:3.3.8");
  await expectAccessible(page);

  await page.goto("/admin/ai");
  await expect(page.getByText("تجريبي (مدمج)").first()).toBeVisible();
  await expect(page.getByText("roadmap.generate").first()).toBeVisible();
  await expectAccessible(page);
});
