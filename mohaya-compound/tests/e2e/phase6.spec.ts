import { expect, test } from "@playwright/test";
import { horizontalOverflow, mockBackend, signIn } from "./mock-backend";

const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const summary = (o: Record<string, unknown> = {}) => ({
  id: "m1", reference: "MR-2026-00041", category: "air_conditioning", description: "AC in the bedroom is not cooling",
  priority: "urgent", status: "scheduled", villa_number: "12", created_at: ago(300), updated_at: ago(100), scheduled_at: ago(-120), overdue: false, ...o,
});
const detail = (o: Record<string, unknown> = {}) => ({
  ...summary(), preferred_at: null, contact_name: "Sara Test", contact_mobile: null, rating: null, rating_comment: null,
  technician: { id: "t1", full_name: "Majed AC Tech", mobile: null, is_external: true }, pass_issued: false, pass_token: null,
  history: [{ id: "h1", from_status: null, to_status: "submitted", note: null, is_internal: false, actor_name: "Sara Test", created_at: ago(300) }],
  attachments: [], allowed: [], ...o,
});
const techs = [
  { id: "t1", full_name: "Majed AC Tech", mobile: "+966500000301", category: "air_conditioning", is_external: true, is_active: true, open_jobs: 2 },
  { id: "t2", full_name: "Khalid Plumber", mobile: null, category: "plumbing", is_external: false, is_active: true, open_jobs: 0 },
];

test.describe("resident maintenance", () => {
  test("submit a new request", async ({ page }) => {
    await signIn(page, "RESIDENT");
    const calls = await mockBackend(page, { role: "RESIDENT", rpc: { create_maintenance_request: { id: "m9", reference: "MR-2026-00045" } } });
    await page.goto("/resident/requests/new");
    await page.getByRole("button", { name: "Send request" }).click();
    await expect(page.getByText("Choose a service type.")).toBeVisible();
    await expect(page.getByText("Describe the problem in at least 5 characters.")).toHaveCount(0);
    await page.getByText("Plumbing", { exact: true }).click();
    await page.getByLabel("Describe the problem").fill("Leak under the kitchen sink");
    await page.getByText("Urgent", { exact: true }).click();
    await page.getByRole("button", { name: "Send request" }).click();
    await expect(page.getByRole("heading", { name: "Request sent" })).toBeVisible();
    await expect(page.getByText("Reference MR-2026-00045.", { exact: false })).toBeVisible();
    const body = calls.find((c) => c.path.endsWith("/rpc/create_maintenance_request"))?.body as Record<string, unknown>;
    expect(body).toMatchObject({ p_category: "plumbing", p_priority: "urgent", p_description: "Leak under the kitchen sink", p_preferred_at: null });
    expect(String(body.p_client_request_id)).toMatch(/^[0-9a-f-]{36}$/);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("list splits open and closed requests", async ({ page }) => {
    await signIn(page, "RESIDENT");
    await mockBackend(page, { role: "RESIDENT", rpc: { my_maintenance_requests: [summary(), summary({ id: "m3", reference: "MR-2026-00022", status: "closed", category: "electrical", priority: "normal" })] } });
    await page.goto("/resident/requests");
    await expect(page.getByRole("region", { name: "Open requests" }).getByText("Air conditioning")).toBeVisible();
    await expect(page.getByRole("region", { name: "Closed" }).getByText("Electrical")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("confirm a completed job, then rate it", async ({ page }) => {
    await signIn(page, "RESIDENT");
    let n = 0;
    const calls = await mockBackend(page, {
      role: "RESIDENT",
      rpc: {
        maintenance_request_detail: () => (n++ === 0
          ? detail({ status: "completed", allowed: ["resident_confirmed", "reopened"] })
          : detail({ status: "resident_confirmed", allowed: [] })),
        resident_maintenance_action: null, rate_maintenance: null,
      },
    });
    await page.goto("/resident/requests/m1");
    await expect(page.getByRole("heading", { name: "Was the problem fixed?" })).toBeVisible();
    await page.getByRole("button", { name: "Yes, it's fixed" }).click();
    await expect(page.getByRole("heading", { name: "Rate the service" })).toBeVisible();
    expect(calls.find((c) => c.path.endsWith("/rpc/resident_maintenance_action"))?.body).toMatchObject({ p_id: "m1", p_action: "confirm" });
    await page.getByRole("radio", { name: "4 of 5" }).click();
    await page.getByRole("button", { name: "Send rating" }).click();
    await expect.poll(() => calls.find((c) => c.path.endsWith("/rpc/rate_maintenance"))?.body).toMatchObject({ p_id: "m1", p_rating: 4 });
  });

  test("reopen needs a note", async ({ page }) => {
    await signIn(page, "RESIDENT");
    const calls = await mockBackend(page, { role: "RESIDENT", rpc: { maintenance_request_detail: detail({ status: "completed", allowed: ["resident_confirmed", "reopened"] }), resident_maintenance_action: null } });
    await page.goto("/resident/requests/m1");
    await page.getByRole("button", { name: "No, reopen" }).click();
    const reopen = page.getByRole("button", { name: "No, reopen" });
    await expect(reopen).toBeDisabled();
    await page.getByLabel("What is still wrong?").fill("Still leaking");
    await reopen.click();
    await expect.poll(() => calls.find((c) => c.path.endsWith("/rpc/resident_maintenance_action"))?.body).toMatchObject({ p_action: "reopen", p_note: "Still leaking" });
  });
});

test.describe("admin maintenance", () => {
  test("board filters and opens a request", async ({ page }) => {
    await signIn(page, "ADMIN");
    const calls = await mockBackend(page, { role: "ADMIN", rpc: { admin_maintenance_list: [summary({ status: "submitted", overdue: true })] } });
    await page.goto("/admin/maintenance");
    await expect(page.getByText("Overdue").first()).toBeVisible();
    await page.getByRole("button", { name: "Urgent", exact: true }).click();
    await expect.poll(() => calls.filter((c) => c.path.endsWith("/rpc/admin_maintenance_list")).map((c) => (c.body as { p_filter: string }).p_filter)).toContain("urgent");
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("accept, assign a technician with gate pass, add an internal note", async ({ page }) => {
    await signIn(page, "ADMIN");
    const calls = await mockBackend(page, {
      role: "ADMIN",
      rpc: {
        maintenance_request_detail: detail({ status: "submitted", technician: null, allowed: ["accepted", "cancelled", "on_hold"] }),
        list_technicians: techs, update_maintenance_status: null, add_maintenance_note: null, assign_maintenance: { pass_token: null },
      },
    });
    await page.goto("/admin/maintenance/m1");
    await page.getByRole("button", { name: "Accept" }).click();
    await expect.poll(() => calls.find((c) => c.path.endsWith("/rpc/update_maintenance_status"))?.body).toMatchObject({ p_id: "m1", p_to: "accepted" });

    await page.getByLabel("Work note").fill("Spare part needed");
    await page.getByLabel("Internal note (not shown to the resident)").check();
    await page.getByRole("button", { name: "Add note" }).click();
    await expect.poll(() => calls.find((c) => c.path.endsWith("/rpc/add_maintenance_note"))?.body).toMatchObject({ p_note: "Spare part needed", p_internal: true });
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("assign panel sends technician, time and pass", async ({ page }) => {
    await signIn(page, "ADMIN");
    const calls = await mockBackend(page, {
      role: "ADMIN",
      rpc: { maintenance_request_detail: detail({ status: "accepted", technician: null, allowed: ["assigned", "cancelled", "on_hold"] }), list_technicians: techs, assign_maintenance: { pass_token: "x".repeat(43) } },
    });
    await page.goto("/admin/maintenance/m1");
    await page.getByRole("combobox", { name: /Technician/ }).selectOption("t1");
    await page.getByLabel("Appointment").fill("2026-12-20T16:30");
    await expect(page.getByLabel("Issue a gate pass for this visit")).toBeChecked();
    await page.getByRole("button", { name: "Save assignment" }).click();
    await expect.poll(() => calls.find((c) => c.path.endsWith("/rpc/assign_maintenance"))?.body)
      .toMatchObject({ p_id: "m1", p_technician_id: "t1", p_scheduled_at: "2026-12-20T13:30:00.000Z", p_issue_pass: true });
  });

  test("add a technician", async ({ page }) => {
    await signIn(page, "ADMIN");
    const calls = await mockBackend(page, { role: "ADMIN", rpc: { list_technicians: techs, save_technician: { id: "t9" } } });
    await page.goto("/admin/technicians");
    await expect(page.getByText("Majed AC Tech")).toBeVisible();
    await page.getByRole("button", { name: "Add technician" }).click();
    await page.getByLabel("Full name").fill("Test Tiler");
    await page.getByLabel("Mobile").fill("0500000909");
    await page.getByLabel("Specialty").selectOption("tiling");
    await page.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => calls.find((c) => c.path.endsWith("/rpc/save_technician"))?.body)
      .toMatchObject({ p_full_name: "Test Tiler", p_mobile: "+966500000909", p_category: "tiling", p_is_external: false, p_is_active: true });
  });
});
