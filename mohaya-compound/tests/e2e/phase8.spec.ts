import { expect, test } from "@playwright/test";
import { horizontalOverflow, mockBackend, signIn } from "./mock-backend";

const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const days = [...Array(7)].map((_, i) => ({ day: `2026-12-0${i + 1}`, visitor: i, delivery: 2 * i, maintenance: i % 2 }));
const report = {
  from: "2026-12-01", to: "2026-12-07",
  kpis: { visitors: 21, deliveries: 42, technicians: 3, overdue: 2, avg_delivery_minutes: 8.5, avg_visit_minutes: 120, deliveries_not_confirmed: 1,
    alerts: 3, alerts_open: 1, maintenance_created: 5, maintenance_completed: 4, maintenance_urgent: 1, avg_resolution_hours: 20.5, satisfaction: 4.5, ratings: 2 },
  daily: days, hourly: [...Array(24)].map((_, h) => (h > 7 && h < 22 ? h : 0)),
  maintenance_by_category: [{ category: "plumbing", count: 3 }], maintenance_by_status: { completed: 4, submitted: 1 },
  alerts_by_kind: { visit_overdue: 2, invalid_pass: 1 }, top_villas: [{ villa: "12", count: 9 }],
};
const visit = (id: string, o: Record<string, unknown> = {}) => ({
  id, kind: "visitor", visitor_name: `Guest ${id}`, villa_number: "12", status: "exited", checked_in_at: ago(90), checked_out_at: ago(30),
  minutes: 60, overdue: false, guard_name: "Guard Test", response: null, ...o,
});

test.describe("admin reports", () => {
  test("shows KPIs and charts, changes range, exports CSV without contact data", async ({ page }) => {
    await signIn(page, "ADMIN");
    const calls = await mockBackend(page, { role: "ADMIN", rpc: {
      admin_report: report,
      admin_export: { rows: [{ checked_in_at: ago(10), kind: "visitor", visitor_name: "=cmd|' /C calc'!A0", villa: "12", minutes: 5 }], truncated: false },
    } });
    await page.goto("/admin/reports");
    await expect(page.getByRole("heading", { name: "Gate activity" })).toBeVisible();
    await expect(page.getByText("Guest visits")).toBeVisible();
    await expect(page.getByText("4.5")).toBeVisible();
    await expect(page.getByRole("table").first()).toBeAttached(); // accessible data table behind the chart
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: "Last 30 days" }).click();
    await expect.poll(() => calls.filter((c) => c.path.endsWith("/rpc/admin_report")).length).toBeGreaterThan(1);
    const last = calls.filter((c) => c.path.endsWith("/rpc/admin_report")).at(-1)!.body as { p_from: string; p_to: string };
    expect((Date.parse(last.p_to) - Date.parse(last.p_from)) / 86_400_000).toBe(29);

    await page.getByRole("button", { name: "Custom" }).click();
    await page.getByLabel("From").fill("2026-12-10");
    await page.getByLabel("To").fill("2026-12-01");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText("Choose a start date before the end date", { exact: false })).toBeVisible();

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Gate log" }).click();
    const file = await download;
    const csv = await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("Entry,Type,Name,Villa,Minutes");
    expect(csv).toContain("'=cmd"); // formula neutralised
    expect(file.suggestedFilename()).toMatch(/^mohaya-visits-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/);
    await expect(page.getByText("Rows exported: 1.")).toBeVisible();
  });
});

test.describe("visit logs", () => {
  test("visitor log filters, search and pagination", async ({ page }) => {
    await signIn(page, "ADMIN");
    const calls = await mockBackend(page, { role: "ADMIN", rpc: {
      admin_visits: { total: 30, items: [visit("a"), visit("b", { status: "inside", checked_out_at: null, overdue: true, kind: "maintenance" })] },
    } });
    await page.goto("/admin/visitors");
    await expect(page.getByText("Entries: 30")).toBeVisible();
    await expect(page.getByText("Guest a").locator("visible=true").first()).toBeVisible();
    await expect(page.getByText("Overdue").locator("visible=true").first()).toBeVisible();
    const body = () => calls.filter((c) => c.path.endsWith("/rpc/admin_visits")).at(-1)!.body as Record<string, unknown>;
    expect(body().p_kinds).toEqual(["visitor", "maintenance"]);
    await page.getByRole("button", { name: "Technicians" }).click();
    await expect.poll(() => body().p_kinds).toEqual(["maintenance"]);
    await page.getByRole("button", { name: "Inside now" }).click();
    await expect.poll(() => body().p_filter).toBe("inside");
    await page.getByRole("searchbox").fill("12");
    await expect.poll(() => body().p_search).toBe("12");
    await page.getByRole("button", { name: "Next" }).click();
    await expect.poll(() => body().p_offset).toBe(25);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("delivery log has the unconfirmed filter and resident responses", async ({ page }) => {
    await signIn(page, "ADMIN");
    const calls = await mockBackend(page, { role: "ADMIN", rpc: {
      admin_visits: { total: 2, items: [visit("d1", { kind: "delivery", response: "not_mine" }), visit("d2", { kind: "delivery" })] },
    } });
    await page.goto("/admin/deliveries");
    await expect(page.getByRole("heading", { name: "Delivery log" })).toBeVisible();
    await expect(page.getByText("Not theirs").locator("visible=true").first()).toBeVisible();
    await expect(page.getByText("No response").locator("visible=true").first()).toBeVisible();
    await page.getByRole("button", { name: "Not confirmed" }).click();
    await expect.poll(() => (calls.filter((c) => c.path.endsWith("/rpc/admin_visits")).at(-1)!.body as Record<string, unknown>).p_filter).toBe("unconfirmed");
    expect((calls.find((c) => c.path.endsWith("/rpc/admin_visits"))!.body as Record<string, unknown>).p_kinds).toEqual(["delivery"]);
  });
});

test.describe("alerts and audit", () => {
  test("resolve an alert after server confirmation", async ({ page }) => {
    await signIn(page, "ADMIN");
    let resolved = false;
    const calls = await mockBackend(page, { role: "ADMIN", rpc: {
      admin_alerts: () => ({ total: 1, open: resolved ? 0 : 1, items: [{ id: "al1", kind: "visit_overdue", status: resolved ? "resolved" : "open", created_at: ago(30), resolved_at: null,
        villa_number: "41", visitor_name: "Guest Test", visit_kind: "visitor", checked_in_at: ago(600), resolved_by_name: null }] }),
      update_alert: () => { resolved = true; return null; },
    } });
    await page.goto("/admin/alerts");
    await expect(page.getByText("Open alerts: 1")).toBeVisible();
    await expect(page.getByText("not proof of wrongdoing", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Resolve", exact: true }).click();
    await expect(page.getByText("Open alerts: 0")).toBeVisible();
    expect(calls.find((c) => c.path.endsWith("/rpc/update_alert"))?.body).toEqual({ p_alert_id: "al1", p_status: "resolved" });
  });

  test("audit log shows integrity and filters by area", async ({ page }) => {
    await signIn(page, "ADMIN");
    const calls = await mockBackend(page, { role: "ADMIN", rpc: {
      admin_audit_integrity: { broken_at: null, entries: 12, checked_at: ago(0) },
      admin_audit: { total: 1, items: [{ seq: 12, action: "report.export", entity_type: "report", entity_id: null, details: { dataset: "visits", rows: 3 }, created_at: ago(5), actor_name: "Admin Demo" }] },
    } });
    await page.goto("/admin/audit");
    await expect(page.getByText("Log integrity verified: 12 entries", { exact: false })).toBeVisible();
    await expect(page.getByText("report.export")).toBeVisible();
    await page.getByLabel("Area").selectOption("maintenance");
    await expect.poll(() => (calls.filter((c) => c.path.endsWith("/rpc/admin_audit")).at(-1)!.body as Record<string, unknown>).p_area).toBe("maintenance");
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("a broken audit chain is shown as an alert", async ({ page }) => {
    await signIn(page, "ADMIN");
    await mockBackend(page, { role: "ADMIN", rpc: { admin_audit_integrity: { broken_at: 7, entries: 12, checked_at: ago(0) }, admin_audit: { total: 0, items: [] } } });
    await page.goto("/admin/audit");
    await expect(page.getByRole("alert")).toContainText("Integrity check failed at entry 7");
  });
});
