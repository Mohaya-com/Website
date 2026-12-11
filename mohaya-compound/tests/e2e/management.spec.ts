import { expect, test } from "@playwright/test";
import { horizontalOverflow, mockBackend, rpcError, signIn, type MockCall } from "./mock-backend";

const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const last = (calls: MockCall[], fn: string) => calls.filter((c) => c.path.endsWith(`/rpc/${fn}`)).at(-1)?.body as Record<string, unknown> | undefined;
const count = (calls: MockCall[], fn: string) => calls.filter((c) => c.path.endsWith(`/rpc/${fn}`)).length;

const reg = (id: string, o: Record<string, unknown> = {}) => ({
  id, full_name: `Applicant ${id}`, villa_number: "45", mobile: "+966500000045", id_last4: "4321", submitted_at: ago(120),
  status: "pending", reviewed_at: null, reviewer_name: null, review_note: null, villa_taken: false, ...o,
});

test.describe("registration approvals", () => {
  test("approve after server confirmation, reject needs a reason, taken villas can't be approved", async ({ page }) => {
    await signIn(page, "ADMIN");
    let approved = false;
    const calls = await mockBackend(page, { role: "ADMIN", rpc: {
      admin_registrations: () => (approved ? { total: 1, pending: 1, items: [reg("b", { villa_taken: true, villa_number: "12" })] }
        : { total: 2, pending: 2, items: [reg("a"), reg("b", { villa_taken: true, villa_number: "12" })] }),
      review_registration: () => { approved = true; return null; },
    } });
    await page.goto("/admin/registrations");
    await expect(page.getByRole("button", { name: "Pending (2)" })).toBeVisible();
    await expect(page.getByText("•••• 4321").first()).toBeVisible();
    await expect(page.getByText("This villa already has an active resident", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve", exact: true }).nth(1)).toBeDisabled();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: "Approve", exact: true }).first().click();
    await page.getByRole("button", { name: "Confirm approval" }).click();
    await expect(page.getByText("Applicant a is now the resident of villa 45.")).toBeVisible();
    expect(last(calls, "review_registration")).toMatchObject({ p_request_id: "a", p_approve: true });

    await page.getByRole("button", { name: "Reject", exact: true }).first().click();
    await page.getByRole("button", { name: "Reject", exact: true }).last().click();
    await expect(page.getByText("Please write a short reason", { exact: false })).toBeVisible();
    expect(count(calls, "review_registration")).toBe(1);
  });

  test("shows the server error and no success when another admin already reviewed", async ({ page }) => {
    await signIn(page, "ADMIN");
    await mockBackend(page, { role: "ADMIN", rpc: { admin_registrations: { total: 1, pending: 1, items: [reg("a")] }, review_registration: rpcError("ALREADY_REVIEWED") } });
    await page.goto("/admin/registrations");
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await page.getByRole("button", { name: "Confirm approval" }).click();
    await expect(page.getByText("Another admin already reviewed this request.")).toBeVisible();
    await expect(page.getByText("is now the resident", { exact: false })).toHaveCount(0);
  });
});

test.describe("villas and residents", () => {
  test("villa filters, search and adding a range", async ({ page }) => {
    await signIn(page, "ADMIN");
    const villa = (n: number, o: Record<string, unknown> = {}) => ({ id: `v${n}`, number: String(n), is_active: true, resident_name: `Resident ${n}`, resident_status: "active", pending_request: false, visits_30d: n, ...o });
    const calls = await mockBackend(page, { role: "ADMIN", rpc: {
      admin_villas: { total: 3, counts: { all: 120, occupied: 86, vacant: 31, pending: 3, inactive: 2 },
        items: [villa(1), villa(4, { resident_name: null, resident_status: null, pending_request: true }), villa(7, { resident_name: null, resident_status: null, is_active: false })] },
      add_villas: { added: 5, skipped: [] },
    } });
    await page.goto("/admin/villas");
    await expect(page.getByText("Total villas")).toBeVisible();
    await expect(page.getByRole("link", { name: "Review the registration request" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Activate" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Deactivate" })).toHaveCount(0); // occupied and pending villas can't be deactivated
    await page.getByRole("button", { name: "No resident (31)" }).click();
    await expect.poll(() => last(calls, "admin_villas")?.p_filter).toBe("vacant");
    await page.getByPlaceholder("Search by villa number").fill("12");
    await expect.poll(() => last(calls, "admin_villas")?.p_search).toBe("12");

    await page.getByRole("button", { name: "Add villas" }).click();
    await page.getByLabel("Villa numbers").fill("121-125, #9");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("Use numbers, letters or hyphens", { exact: false })).toBeVisible();
    await page.getByLabel("Villa numbers").fill("١٢١-125");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("Added: 5. Already existed: 0.")).toBeVisible();
    expect(last(calls, "add_villas")?.p_numbers).toEqual(["121", "122", "123", "124", "125"]);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("suspending a resident requires a reason and waits for the server", async ({ page }) => {
    await signIn(page, "ADMIN");
    const calls = await mockBackend(page, { role: "ADMIN", rpc: {
      admin_residents: { total: 1, items: [{ profile_id: "p1", full_name: "Sara Test", villa_number: "12", mobile: "+966500000012", id_last4: "1234", status: "active", status_reason: null, since: ago(60 * 24 * 90) }] },
      set_account_status: null,
    } });
    await page.goto("/admin/residents");
    await expect(page.getByRole("link", { name: "+966 50 000 0012" })).toHaveAttribute("href", "tel:+966500000012");
    await page.getByRole("button", { name: "Suspend", exact: true }).click();
    await page.getByRole("button", { name: "Suspend", exact: true }).click();
    await expect(page.getByText("Please write a short reason", { exact: false })).toBeVisible();
    await page.getByLabel("Reason for suspension", { exact: false }).fill("Synthetic: moved out");
    await page.getByRole("button", { name: "Suspend", exact: true }).click();
    await expect(page.getByText("Sara Test's account is suspended.")).toBeVisible();
    expect(last(calls, "set_account_status")).toEqual({ p_profile_id: "p1", p_status: "suspended", p_reason: "Synthetic: moved out" });
  });
});

test.describe("staff accounts", () => {
  const staff = [
    { profile_id: "a1", full_name: "Admin Test", username: "admin", employee_id: null, mobile: null, role: "ADMIN", status: "active", created_at: ago(9000), is_self: true },
    { profile_id: "g1", full_name: "Gate Guard Test", username: "guard.one", employee_id: "G-1001", mobile: null, role: "SECURITY_GUARD", status: "active", created_at: ago(9000), is_self: false },
  ];

  test("creates a guard through the server function, validates locally first", async ({ page }) => {
    await signIn(page, "ADMIN");
    const calls = await mockBackend(page, { role: "ADMIN", rpc: { admin_staff: staff }, functions: { "admin-create-staff": { status: 201, json: { id: "new" } } } });
    await page.goto("/admin/guards");
    await expect(page.getByText("@guard.one")).toBeVisible();
    await page.getByRole("button", { name: "Admins (1)" }).click();
    await expect(page.getByText("You", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Suspend", exact: true })).toHaveCount(0); // can't suspend yourself

    await page.getByRole("button", { name: "Add account" }).click();
    await page.getByLabel("Full name").fill("Gate Guard Sample");
    await page.getByLabel("Username").fill("Guard Sample");
    await page.getByLabel("Temporary password").fill("abc");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("Use 3–40 lowercase letters", { exact: false })).toBeVisible();
    await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
    expect(calls.some((c) => c.path.includes("/functions/v1/admin-create-staff"))).toBe(false);

    await page.getByLabel("Username").fill("Guard.Sample");
    await page.getByLabel("Employee ID").fill("g-2001");
    await page.getByLabel("Temporary password").fill("Synthetic2026");
    await page.getByLabel("Confirm password").fill("Synthetic2026");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("Account created for Gate Guard Sample (username guard.sample).")).toBeVisible();
    const call = calls.find((c) => c.path.includes("/functions/v1/admin-create-staff"))!;
    expect(call.body).toMatchObject({ role: "SECURITY_GUARD", username: "guard.sample", employeeId: "G-2001", password: "Synthetic2026" });
    expect(call.body).not.toHaveProperty("confirm");
  });

  test("shows a taken username from the server", async ({ page }) => {
    await signIn(page, "ADMIN");
    await mockBackend(page, { role: "ADMIN", rpc: { admin_staff: staff }, functions: { "admin-create-staff": { status: 409, json: { error: "USERNAME_TAKEN" } } } });
    await page.goto("/admin/guards");
    await page.getByRole("button", { name: "Add account" }).click();
    await page.getByLabel("Full name").fill("Gate Guard Sample");
    await page.getByLabel("Username").fill("guard.one");
    await page.getByLabel("Temporary password").fill("Synthetic2026");
    await page.getByLabel("Confirm password").fill("Synthetic2026");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("This username or employee ID is already in use.")).toBeVisible();
  });
});

test.describe("settings", () => {
  const settings = {
    "visit.thresholds": { delivery: { warning: 15, escalation: 25 }, visitor: { warning: 240, escalation: 480 }, maintenance: { warning: 180, escalation: 360 } },
    "invitation.max_validity_hours": 24, "delivery.optional_fields": { company: false, nationality: false, vehicle: false, mobile: false },
    "retention.days": { visits: 365, identity_after_last_visit: 90, notifications: 90 },
    "identity.capture_enabled": false, "security.require_admin_mfa": true,
  };

  test("validates, saves one section at a time and keeps operator settings locked", async ({ page }) => {
    await signIn(page, "ADMIN");
    const calls = await mockBackend(page, { role: "ADMIN", rpc: { admin_settings: settings, update_setting: null } });
    await page.goto("/admin/settings");
    await expect(page.getByText("Identity document capture")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /capture/i })).toHaveCount(0);

    const delivery = page.locator("fieldset").first();
    await delivery.getByLabel("Warning after").fill("30");
    await page.getByRole("button", { name: "Save" }).first().click();
    await expect(page.getByText("The alert time must be later than the warning time", { exact: false })).toBeVisible();
    expect(count(calls, "update_setting")).toBe(0);

    await delivery.getByLabel("Warning after").fill("10");
    await page.getByRole("button", { name: "Save" }).first().click();
    await expect(page.getByText("Saved.")).toBeVisible();
    expect(last(calls, "update_setting")).toMatchObject({ p_key: "visit.thresholds", p_value: { delivery: { warning: 10, escalation: 25 } } });

    await page.getByLabel("Delivery company").check();
    await page.getByRole("button", { name: "Save" }).nth(2).click();
    await expect.poll(() => last(calls, "update_setting")?.p_key).toBe("delivery.optional_fields");
    expect(last(calls, "update_setting")?.p_value).toEqual({ company: true, nationality: false, vehicle: false, mobile: false });
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});
