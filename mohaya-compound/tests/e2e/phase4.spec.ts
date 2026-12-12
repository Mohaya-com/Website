import { expect, test } from "@playwright/test";
import { horizontalOverflow, mockBackend, signIn, type MockCall } from "./mock-backend";

const iso = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const workers = [
  { id: "w1", full_name: "Ahmed Delivery Test", id_last4: "0001", id_expiry: "2030-01-01", last_visit_at: iso(600), last_villa: "27", inside: false },
  { id: "w2", full_name: "Busy Worker Test", id_last4: null, id_expiry: null, last_visit_at: iso(5), last_villa: "88", inside: true },
];
const villas = [{ number: "12", has_resident: true }, { number: "13", has_resident: false }];

test.describe("guard delivery entry", () => {
  test("returning worker: select, villa, check in", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    const calls = await mockBackend(page, {
      role: "SECURITY_GUARD",
      rpc: {
        search_delivery_workers: workers, villa_directory: villas,
        check_in_delivery: { visit_id: "nv", villa_number: "12", checked_in_at: new Date().toISOString(), residents_notified: 1 },
      },
    });
    await page.goto("/guard/delivery");
    await expect(page.getByRole("button", { name: /Busy Worker Test/ })).toBeDisabled();
    await page.getByRole("button", { name: /Ahmed Delivery Test/ }).click();
    const villa = page.getByRole("textbox", { name: "Villa number" });
    await villa.fill("99");
    await expect(page.getByText("This villa number does not exist in the compound.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Check in" })).toBeDisabled();
    await villa.fill("١٢"); // Arabic-Indic digits are accepted
    await expect(page.getByText("Villa 12 • the resident will be notified")).toBeVisible();
    await page.getByRole("button", { name: "Check in" }).click();
    await expect(page.getByRole("heading", { name: "Checked in" })).toBeVisible();
    await expect(page.getByText("The resident has been notified.")).toBeVisible();
    const body = calls.find((c) => c.path.endsWith("/rpc/check_in_delivery"))?.body as Record<string, string>;
    expect(body).toMatchObject({ p_visitor_profile_id: "w1", p_villa_number: "12" });
    expect(body.p_client_request_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("new worker without ID while identity capture is off", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    const calls = await mockBackend(page, {
      role: "SECURITY_GUARD",
      rpc: { search_delivery_workers: [], villa_directory: villas },
      functions: { "delivery-worker": { status: 201, json: { worker: { ...workers[0], id: "w9", full_name: "New Worker Test", last_visit_at: null, last_villa: null } } } },
    });
    await page.goto("/guard/delivery");
    await page.getByRole("button", { name: "New delivery worker" }).click();
    await expect(page.getByText(/Recording ID numbers is switched off/)).toBeVisible();
    await expect(page.getByLabel("National ID or Iqama number")).toHaveCount(0);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Enter the full name.")).toBeVisible();
    await page.getByLabel("Full name").fill("New Worker Test");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("textbox", { name: "Villa number" })).toBeFocused();
    const sent = calls.find((c: MockCall) => c.path.endsWith("/functions/v1/delivery-worker"))?.body as Record<string, unknown>;
    expect(sent).toMatchObject({ action: "create", fullName: "New Worker Test" });
    expect(sent.nationalId).toBeUndefined();
  });

  test("typing a full ID number looks the worker up automatically", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    const calls = await mockBackend(page, {
      role: "SECURITY_GUARD",
      rpc: { search_delivery_workers: workers, villa_directory: villas },
      functions: { "delivery-worker": { status: 200, json: { worker: workers[0] } } },
    });
    await page.goto("/guard/delivery");
    await page.getByRole("searchbox", { name: "Find the delivery worker" }).fill("١٩٨٧٦٥٤٣٢٢");
    // No button press: the record appears on its own.
    await expect(page.getByRole("button", { name: /Ahmed Delivery Test/ })).toBeVisible();
    const sent = calls.find((c: MockCall) => c.path.endsWith("/functions/v1/delivery-worker"))?.body as Record<string, unknown>;
    expect(sent).toMatchObject({ action: "lookup", nationalId: "1987654322" });
    expect(page.url()).not.toContain("1987654322"); // the ID never goes into the URL
  });

  test("an unknown ID number says so and offers registration", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    await mockBackend(page, {
      role: "SECURITY_GUARD",
      rpc: { search_delivery_workers: workers, villa_directory: villas },
      functions: { "delivery-worker": { status: 200, json: { worker: null } } },
    });
    await page.goto("/guard/delivery");
    await page.getByRole("searchbox", { name: "Find the delivery worker" }).fill("1987654322");
    await expect(page.getByText("No record with this number. Register a new worker.")).toBeVisible();
    await page.getByRole("button", { name: "New delivery worker" }).click();
    await expect(page.getByLabel("Full name")).toBeVisible();
  });

  test("typing an ID in the new-worker form brings up the existing record", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    const calls = await mockBackend(page, {
      role: "SECURITY_GUARD",
      rpc: { search_delivery_workers: [], villa_directory: villas },
      functions: { "delivery-worker": { status: 200, json: { worker: workers[0] } } },
    });
    await page.route("http://mock.invalid/rest/v1/system_settings**", (r) =>
      r.fulfill({ json: { value: true }, headers: { "access-control-allow-origin": "*" } }));
    await page.goto("/guard/delivery");
    await page.getByRole("dialog").getByRole("button", { name: "Enter manually" }).click();
    await page.getByLabel("National ID or Iqama number").fill("1987654322");
    await expect(page.getByRole("heading", { name: "This worker is already registered. Check the name, then continue." })).toBeAttached();
    await expect(page.getByRole("button", { name: /Ahmed Delivery Test/ })).toBeVisible();
    expect(calls.filter((c: MockCall) => c.path.endsWith("/functions/v1/delivery-worker")).map((c) => (c.body as Record<string, unknown>).action)).toEqual(["lookup"]);
    await page.getByRole("button", { name: "Continue" }).first().click();
    await expect(page.getByRole("textbox", { name: "Villa number" })).toBeVisible();
  });

  test("with identity capture on, ID and name are required; expiry and mobile are optional", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    await mockBackend(page, { role: "SECURITY_GUARD", rpc: { search_delivery_workers: [], villa_directory: villas } });
    await page.route("http://mock.invalid/rest/v1/system_settings**", (r) =>
      r.fulfill({ json: { value: true }, headers: { "access-control-allow-origin": "*" } }));
    const sent: Record<string, unknown>[] = [];
    await page.route("http://mock.invalid/functions/v1/delivery-worker", async (r) => {
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
      const body = r.request().postDataJSON() as Record<string, unknown>;
      sent.push(body);
      const json = body.action === "lookup" ? { worker: null } : { worker: { ...workers[0], id: "w9", full_name: body.fullName, last_visit_at: null, last_villa: null } };
      return r.fulfill({ status: body.action === "lookup" ? 200 : 201, json, headers: { "access-control-allow-origin": "*" } });
    });
    await page.goto("/guard/delivery");
    await page.getByRole("dialog").getByRole("button", { name: "Enter manually" }).click();
    const idBox = page.getByLabel("National ID or Iqama number");
    await expect(idBox).toBeFocused(); // the ID number comes first
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Enter the National ID or Iqama number.")).toBeVisible();
    await expect(page.getByText("Enter the full name.")).toBeVisible();
    await idBox.fill("1987654322");
    await page.getByLabel("Full name").fill("New Worker Test");
    await page.getByLabel("Mobile number").fill("0512");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("A Saudi mobile number starting with 05.")).toBeVisible();
    await page.getByLabel("Mobile number").fill("٠٥٥٠٠٠٠٠٠١");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("textbox", { name: "Villa number" })).toBeVisible();
    expect(sent.find((b) => b.action === "create")).toMatchObject({ nationalId: "1987654322", fullName: "New Worker Test", mobile: "+966550000001" });
  });

  test("server refusal is shown, not a fake success", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    await mockBackend(page, { role: "SECURITY_GUARD", rpc: { search_delivery_workers: workers, villa_directory: villas } });
    await page.route("http://mock.invalid/rest/v1/rpc/check_in_delivery", (r) =>
      r.fulfill({ status: 400, json: { code: "P0001", message: "ALREADY_INSIDE", hint: "ALREADY_INSIDE" }, headers: { "access-control-allow-origin": "*" } }));
    await page.goto("/guard/delivery");
    await page.getByRole("button", { name: /Ahmed Delivery Test/ }).click();
    await page.getByRole("textbox", { name: "Villa number" }).fill("12");
    await page.getByRole("button", { name: "Check in" }).click();
    await expect(page.getByText("This worker is already inside the compound. Check them out first.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Checked in" })).toHaveCount(0);
  });
});

test.describe("guard check-out list", () => {
  test("search by villa and filter by type", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    await mockBackend(page, { role: "SECURITY_GUARD" });
    await page.goto("/guard/checkout");
    await expect(page.getByText("2 inside")).toBeVisible();
    await page.getByRole("searchbox", { name: "Search active visits" }).fill("27");
    await expect(page.getByText("Khalid Guest Test")).toBeVisible();
    await expect(page.getByText("Ahmed Delivery Test")).toHaveCount(0);
    await page.getByRole("searchbox", { name: "Search active visits" }).fill("");
    await page.getByRole("button", { name: "Deliveries", exact: true }).click();
    await expect(page.getByText("Ahmed Delivery Test")).toBeVisible();
    await expect(page.getByText("Khalid Guest Test")).toHaveCount(0);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("one tap checks out", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    const calls = await mockBackend(page, { role: "SECURITY_GUARD", rpc: { check_out_visit: { duration_minutes: 65, missing_confirmation: false } } });
    await page.goto("/guard/inside");
    await page.getByRole("button", { name: "Check out — Khalid Guest Test" }).click();
    await expect(page.getByText(/Khalid Guest Test checked out • 65 min/)).toBeVisible();
    expect(calls.find((c) => c.path.endsWith("/rpc/check_out_visit"))?.body).toEqual({ p_visit_id: "v2" });
  });
});

test.describe("resident deliveries", () => {
  test("history and active delivery", async ({ page }) => {
    await signIn(page, "RESIDENT");
    await mockBackend(page, {
      role: "RESIDENT",
      rpc: {
        resident_deliveries: [
          { id: "a", visitor_name: "Ahmed", checked_in_at: iso(3), checked_out_at: null, duration_minutes: null, response: null, missing_confirmation: false },
          { id: "b", visitor_name: "Rahul", checked_in_at: iso(600), checked_out_at: iso(589), duration_minutes: 11, response: "received", missing_confirmation: false },
          { id: "c", visitor_name: "Omar", checked_in_at: iso(900), checked_out_at: iso(891), duration_minutes: 9, response: null, missing_confirmation: true },
        ],
      },
    });
    await page.goto("/resident/deliveries");
    await expect(page.getByRole("heading", { name: "On the way to you", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Order received" })).toBeVisible();
    await expect(page.getByText("Rahul")).toBeVisible();
    await expect(page.getByText("Not confirmed")).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});
