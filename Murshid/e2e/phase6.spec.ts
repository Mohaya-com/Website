import { expect, test, type Page } from "@playwright/test";
import { loadDemoData, startIntegrationMocks, type IntegrationMocks } from "../packages/integrations/src/mocks/index";
import { DEMO, expectAccessible, signIn } from "./helpers";

/**
 * Phase 6: scale (docs/DEMO.md). The tenant admin tests and syncs ServiceNow and Jira against the
 * local mocks, tries an internal address and is refused, and tests Teams and Outlook; an imported
 * incident links back to its source; the CCO compares Demo Bank with its fictional peers, the
 * domain with too few banks stays hidden, and the size band narrows the cohort; the admin leaves
 * and rejoins the benchmark; the platform operator sees aggregates only; people without the
 * permission are kept out. The tests can run again on the same seeded data.
 */
test.describe.configure({ mode: "serial" });

const ADMIN = `fahad.alqahtani@${DEMO}`;
const CCO = `khalid.aldosari@${DEMO}`;
const CIO = `abdullah.alharbi@${DEMO}`;
const EXECUTOR = `lama.alsubaie@${DEMO}`;
const PLATFORM = "platform.admin@murshid.example";

let mocks: IntegrationMocks | null = null;

test.beforeAll(async () => {
  const secret = process.env.MOCK_INTEGRATIONS_SECRET;
  if (!secret) throw new Error("Set MOCK_INTEGRATIONS_SECRET (see .env.example) and re-seed.");
  // The seeded connections point at the mock port; a mock already running there (pnpm
  // mock:integrations) serves the same records.
  try {
    mocks = await startIntegrationMocks({ port: Number(process.env.MOCK_INTEGRATIONS_PORT ?? 4010), secret });
    loadDemoData(mocks);
  } catch {
    mocks = null;
  }
});

test.afterAll(async () => {
  await mocks?.close();
});

async function expectNoSideScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

test("the admin tests and syncs ServiceNow and Jira, and an internal address is refused", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/admin/integrations");
  await expect(page.getByRole("heading", { level: 1, name: "التكاملات" })).toBeVisible();
  const sn = page.locator("#servicenow");
  await expect(sn.getByText("مرتبط")).toBeVisible();
  // The seeded history: a run the server refused, then an import.
  await expect(sn.getByText(/answered 401/).first()).toBeVisible();
  await expectAccessible(page);

  await sn.getByRole("button", { name: "اختبار الاتصال" }).click();
  await expect(sn.getByText("الاتصال يعمل.")).toBeVisible();
  await sn.getByRole("button", { name: "مزامنة الآن" }).click();
  await expect(sn.getByText(/اكتملت المزامنة/)).toBeVisible({ timeout: 30_000 });

  const jira = page.locator("#jira_sm");
  await jira.getByRole("button", { name: "اختبار الاتصال" }).click();
  await expect(jira.getByText("الاتصال يعمل.")).toBeVisible();
  await jira.getByRole("button", { name: "مزامنة الآن" }).click();
  await expect(jira.getByText(/اكتملت المزامنة/)).toBeVisible({ timeout: 30_000 });

  // The cloud metadata address is not a public address: refused before anything is sent.
  await sn.getByText("تعديل الإعدادات").click();
  const url = sn.getByRole("textbox", { name: "رابط النسخة", exact: true });
  await url.fill("https://169.254.169.254/latest");
  await sn.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(sn.getByText("هذا العنوان غير مسموح به؛ يجب أن يكون HTTPS وضمن قائمة الخوادم المسموح بها.")).toBeVisible();
  await page.reload();
  await expect(sn.getByText("مرتبط")).toBeVisible();

  // Teams and Outlook are switched off in the demo; their tests still reach the mocks.
  if (mocks) {
    const posts = mocks.teams.posts.length;
    const teams = page.locator("#teams_webhook");
    await expect(teams.getByText("متوقف")).toBeVisible();
    await teams.getByRole("button", { name: "اختبار الاتصال" }).click();
    await expect(teams.getByText("الاتصال يعمل.")).toBeVisible();
    expect(mocks.teams.posts.length).toBe(posts + 1);
    const graph = page.locator("#microsoft_graph");
    await graph.getByRole("button", { name: "اختبار الاتصال" }).click();
    await expect(graph.getByText("الاتصال يعمل.")).toBeVisible();
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expectNoSideScroll(page);
  await page.setViewportSize({ width: 1280, height: 800 });
});

test("an imported incident is read-only and links to its ServiceNow record", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/itsm/incidents?q=${encodeURIComponent("امتلاء مساحة قرص على خادم التقارير")}`);
  await page.getByRole("link", { name: /امتلاء مساحة قرص على خادم التقارير/ }).first().click();
  await page.waitForURL(/\/itsm\/incidents\/[0-9a-f-]{36}$/);
  await expect(page.getByText("مستورد من ServiceNow", { exact: true })).toBeVisible();
  const link = page.getByRole("link", { name: /فتح في ServiceNow/ });
  await expect(link).toHaveAttribute("href", /\/sn\/nav_to\.do\?uri=incident\.do%3Fsys_id%3D/);
  await expect(link).toHaveAttribute("rel", /noopener/);
  await expectAccessible(page);
});

test("the CCO compares Demo Bank with its peers; too few banks shows nothing", async ({ page }) => {
  await signIn(page, CCO);
  await page.goto("/benchmark");
  await expect(page.getByRole("heading", { level: 1, name: "المقارنة بالنظراء" })).toBeVisible();
  await expect(page.getByText("مشارك", { exact: true })).toBeVisible();
  const table = page.getByRole("region", { name: "المقارنة حسب المجال" });
  const overall = table.getByRole("row", { name: /الإطار إجمالًا/ });
  await expect(overall.getByText("الوسط الأدنى").or(overall.getByText("دون أغلب النظراء"))).toBeVisible();
  // Only four other banks have a level for domain 3.4.
  const d34 = table.getByRole("row", { name: /3\.4/ });
  await expect(d34.getByText("أقل من 5 بنوك")).toBeVisible();
  // The CCO may read the comparison but not change the bank's participation.
  await expect(page.getByText("مدير المنشأة هو من يقرر مشاركة البنك.")).toBeVisible();
  await expect(page.getByRole("button", { name: "إيقاف المشاركة" })).toHaveCount(0);
  await expectAccessible(page);

  // Banks of the same size: five medium-sized peers, so 3.1 still compares.
  await page.getByLabel("المقارنة مع").selectOption({ label: "البنوك في فئتي (بنك متوسط الحجم)" });
  await page.getByRole("button", { name: "عرض", exact: true }).click();
  await page.waitForURL(/cohort=segment/);
  await expect(table.getByRole("row", { name: /3\.1/ }).getByText("أقل من 5 بنوك")).toHaveCount(0);
  await expect(table.getByRole("row", { name: /3\.4/ }).getByText("أقل من 5 بنوك")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expectNoSideScroll(page);
  await page.setViewportSize({ width: 1280, height: 800 });
});

test("the admin leaves the benchmark and sees only Demo Bank's levels, then rejoins", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/benchmark");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "إيقاف المشاركة" }).click();
  await expect(page.getByText("شاركوا لتروا موقعكم بين البنوك الأخرى. حتى ذلك الحين تَرَون مستوياتكم فقط.")).toBeVisible();
  await expect(page.getByText("الوسيط", { exact: true })).toBeVisible();
  await expect(page.getByText("أقل من 5 بنوك")).toHaveCount(0);

  await page.getByLabel("فئة الحجم (اختياري)").selectOption({ label: "بنك متوسط الحجم" });
  await page.getByRole("button", { name: "المشاركة", exact: true }).click();
  await expect(page.getByText("مشارك", { exact: true })).toBeVisible();
  await expect(page.getByText("أقل من 5 بنوك").first()).toBeVisible();
});

test("the CIO reads the benchmark in English; the platform sees aggregates only; others are kept out", async ({ page }) => {
  await signIn(page, CIO);
  await page.goto("/benchmark");
  await expect(page.getByRole("heading", { level: 1, name: "Peer benchmark" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Framework overall/ })).toBeVisible();
  await expectAccessible(page);
  await page.goto("/admin/integrations");
  await expect(page).toHaveURL(/\/forbidden/);

  await signIn(page, EXECUTOR);
  await page.goto("/benchmark");
  await expect(page).toHaveURL(/\/forbidden/);

  await signIn(page, PLATFORM);
  await page.goto("/platform/benchmark");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // Every participant with a recent level: the seven fictional peers and Demo Bank.
  await expect(page.getByText(/: 8$/)).toBeVisible();
  await expect(page.getByText("Demo Bank")).toHaveCount(0);
  await expect(page.getByText("البنك التجريبي")).toHaveCount(0);
  await expectAccessible(page);
});

test("the admin creates a SCIM token; the directory provisions, deactivates and removes a user; a revoked token is refused", async ({ page }) => {
  const stamp = Date.now();
  const tokenName = `Entra ID e2e ${stamp}`;
  await signIn(page, ADMIN);
  await page.goto("/admin/scim");
  await expect(page.getByRole("heading", { level: 1, name: "التزويد التلقائي للمستخدمين (SCIM)" })).toBeVisible();
  await page.getByRole("textbox", { name: "اسم الرمز", exact: true }).fill(tokenName);
  await page.getByRole("button", { name: "إنشاء رمز" }).click();
  await expect(page.getByText("انسخ الرمز الآن")).toBeVisible();
  const token = (await page.getByText(/^msc_[A-Za-z0-9_-]{40,}$/).textContent())!.trim();
  await expectAccessible(page);

  const auth = { authorization: `Bearer ${token}` };
  const userName = `scim.e2e.${stamp}@${DEMO}`;
  const created = await page.request.post("/api/scim/v2/Users", {
    headers: { ...auth, "content-type": "application/scim+json" },
    data: { schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"], userName, externalId: `e2e-${stamp}`, displayName: "SCIM E2E", active: true },
  });
  expect(created.status()).toBe(201);
  expect(created.headers()["content-type"]).toContain("application/scim+json");
  const user = (await created.json()) as { id: string; active: boolean };
  expect(user.active).toBe(true);

  const found = await page.request.get(`/api/scim/v2/Users?filter=${encodeURIComponent(`userName eq "${userName}"`)}`, { headers: auth });
  expect(((await found.json()) as { totalResults: number }).totalResults).toBe(1);
  const off = await page.request.patch(`/api/scim/v2/Users/${user.id}`, {
    headers: auth,
    data: { schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"], Operations: [{ op: "Replace", path: "active", value: "False" }] },
  });
  expect(((await off.json()) as { active: boolean }).active).toBe(false);
  expect((await page.request.delete(`/api/scim/v2/Users/${user.id}`, { headers: auth })).status()).toBe(204);
  expect((await page.request.get(`/api/scim/v2/Users/${user.id}`, { headers: auth })).status()).toBe(404);
  const config = await page.request.get("/api/scim/v2/ServiceProviderConfig", { headers: auth });
  expect(((await config.json()) as { patch: { supported: boolean } }).patch.supported).toBe(true);
  expect((await page.request.get("/api/scim/v2/Users", { headers: { authorization: "Bearer msc_wrong" } })).status()).toBe(401);

  // The list shows the token's last use; revoking it stops the directory at once.
  await page.reload();
  const row = page.getByRole("row", { name: new RegExp(tokenName) });
  await expect(row.getByText("فعّال")).toBeVisible();
  await expect(row.getByText("لم يُستخدم")).toHaveCount(0);
  page.once("dialog", (d) => void d.accept());
  await row.getByRole("button", { name: /إلغاء الرمز/ }).click();
  await expect(row.getByText("مُلغى")).toBeVisible();
  expect((await page.request.get("/api/scim/v2/Users", { headers: auth })).status()).toBe(401);
});

test("the Content-Security-Policy lets each page's own scripts run and blocks injected ones", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && /Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text());
  });
  await signIn(page, ADMIN);
  for (const path of ["/dashboard", "/tasks", "/tasks?view=calendar", "/tasks?view=gantt", "/reports", "/itsm", "/benchmark", "/admin/scim"]) {
    const res = await page.goto(path);
    const csp = res!.headers()["content-security-policy"] ?? "";
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("frame-ancestors 'none'");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // Next.js's own scripts carry the request's nonce.
    const nonce = /'nonce-([^']+)'/.exec(csp)![1];
    expect(await page.evaluate((n) => [...document.scripts].every((s) => s.nonce === n), nonce)).toBe(true);
  }
  // The page hydrated under the policy: the token form's button is enabled only once React runs.
  await expect(page.getByRole("button", { name: "إنشاء رمز" })).toBeEnabled();
  expect(violations).toEqual([]);

  // Markup injected into the page can't run code: inline handlers are refused.
  const blocked = await page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        document.addEventListener("securitypolicyviolation", () => resolve(true), { once: true });
        document.body.insertAdjacentHTML("beforeend", '<img src="data:," onerror="window.__injected = 1" alt="">');
        setTimeout(() => resolve(false), 2000);
      }),
  );
  expect(blocked).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { __injected?: number }).__injected)).toBeUndefined();
});
