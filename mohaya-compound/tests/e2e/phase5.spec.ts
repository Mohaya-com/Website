import { expect, test } from "@playwright/test";
import { horizontalOverflow, mockBackend, signIn } from "./mock-backend";

const at = (minFromNow: number) => new Date(Date.now() + minFromNow * 60_000).toISOString();
const TOKEN = "Qm9oYXlhLXBhc3MtZGVtby10b2tlbi0wMDAwMDAwMDAx";
const inv = (id: string, name: string, from: number, hours: number, status: string, origin = "resident") => ({
  id, visitor_name: name, visitor_mobile: origin === "resident" ? "+966500000201" : null,
  valid_from: at(from), valid_until: at(from + hours * 60), status, origin, used_at: null,
});
const myInvitations = {
  requests: [inv("r1", "Walkin Visitor Test", -5, 2, "pending_approval", "guard_request")],
  upcoming: [inv("i1", "Khalid Guest Test", 90, 4, "active")],
  past: [inv("i3", "Fahad Past Test", -1800, 4, "used")],
};
const rpcErr = (code: string) => ({ status: 400, json: { code: "P0001", message: code, hint: code }, headers: { "access-control-allow-origin": "*" } });

test.describe("resident invitations", () => {
  test("create an invitation and get a shareable pass", async ({ page }) => {
    await signIn(page, "RESIDENT");
    const calls = await mockBackend(page, { role: "RESIDENT", rpc: { my_invitations: myInvitations, create_invitation: { id: "n1", token: TOKEN } } });
    await page.goto("/resident/visitors/new");
    await page.getByRole("button", { name: "Create invitation" }).click();
    await expect(page.getByText("Enter the visitor's name.")).toBeVisible();
    const [m, n] = [await page.getByLabel("Visitor mobile").boundingBox(), await page.getByLabel("Visitor name").boundingBox()];
    expect(m!.y).toBeLessThan(n!.y); // mobile comes first
    await expect(page.getByText("Invitation valid for")).toHaveCount(0); // fixed 24 h, one entry
    await page.getByLabel("Visitor mobile").fill("0500000201");
    // A previous visitor of this villa: the name fills itself.
    await expect(page.getByText("Previous visitor: the name was filled in automatically.")).toBeVisible();
    await expect(page.getByLabel("Visitor name")).toHaveValue("Khalid Guest Test");
    await page.getByRole("button", { name: "Create invitation" }).click();
    await expect(page.getByRole("heading", { name: "Invitation created" })).toBeVisible();
    await expect(page.getByRole("img", { name: /Visitor pass/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "WhatsApp", exact: true })).toHaveAttribute("href", new RegExp(`wa\\.me/\\?text=.*${TOKEN}`));
    const body = calls.find((c) => c.path.endsWith("/rpc/create_invitation"))?.body as Record<string, unknown>;
    expect(body).toMatchObject({ p_visitor_name: "Khalid Guest Test", p_visitor_mobile: "+966500000201", p_hours: 24 });
    expect(Math.abs(new Date(String(body.p_valid_from)).getTime() - Date.now())).toBeLessThan(60_000); // today = starts now
    expect(String(body.p_client_request_id)).toMatch(/^[0-9a-f-]{36}$/);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("a new mobile number fills nothing; a later date starts at that day's beginning", async ({ page }) => {
    await signIn(page, "RESIDENT");
    const calls = await mockBackend(page, { role: "RESIDENT", rpc: { my_invitations: myInvitations, create_invitation: { id: "n2", token: TOKEN } } });
    await page.goto("/resident/visitors/new");
    await page.getByLabel("Visitor mobile").fill("0559999999");
    await page.waitForTimeout(500);
    await expect(page.getByText("Previous visitor: the name was filled in automatically.")).toHaveCount(0);
    await expect(page.getByLabel("Visitor name")).toHaveValue("");
    await page.getByLabel("Visitor name").fill("New Guest Test");
    const later = new Date(Date.now() + 3 * 3600_000 + 2 * 86400_000).toISOString().slice(0, 10);
    await page.getByLabel("Visit date").fill(later);
    await page.getByRole("button", { name: "Create invitation" }).click();
    await expect(page.getByRole("heading", { name: "Invitation created" })).toBeVisible();
    const body = calls.find((c) => c.path.endsWith("/rpc/create_invitation"))?.body as Record<string, unknown>;
    expect(new Date(String(body.p_valid_from)).toISOString()).toBe(new Date(`${later}T00:00:00+03:00`).toISOString());
    expect(body).toMatchObject({ p_hours: 24, p_visitor_name: "New Guest Test" });
  });

  test("server duplicate error is shown", async ({ page }) => {
    await signIn(page, "RESIDENT");
    await mockBackend(page, { role: "RESIDENT", rpc: { my_invitations: myInvitations } });
    await page.route("http://mock.invalid/rest/v1/rpc/create_invitation", (r) => r.fulfill(rpcErr("DUPLICATE_INVITATION")));
    await page.goto("/resident/visitors/new");
    await page.getByLabel("Visitor name").fill("Khalid Guest Test");
    await page.getByLabel("Visitor mobile").fill("0500000201");
    await page.getByRole("button", { name: "Create invitation" }).click();
    await expect(page.getByText("This visitor already has an invitation at that time.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Invitation created" })).toHaveCount(0);
  });

  test("list, approve a gate request, and cancel an invitation", async ({ page }) => {
    await signIn(page, "RESIDENT");
    const calls = await mockBackend(page, {
      role: "RESIDENT",
      rpc: { my_invitations: myInvitations, decide_gate_request: null, cancel_invitation: null, invitation_token: TOKEN },
    });
    page.on("dialog", (d) => void d.accept());
    await page.goto("/resident/visitors");
    await expect(page.getByText("Walkin Visitor Test is at the gate and asks to visit your villa.")).toBeVisible();
    await page.getByRole("button", { name: "Allow entry" }).click();
    await expect(page.getByText("Allowed. Security will let the visitor in.")).toBeVisible();
    expect(calls.find((c) => c.path.endsWith("/rpc/decide_gate_request"))?.body).toEqual({ p_invitation_id: "r1", p_approve: true });

    await page.getByRole("button", { name: "Show pass" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("button", { name: "Cancel invitation" }).click();
    await expect(page.getByText("Invitation cancelled.")).toBeVisible();
    expect(calls.find((c) => c.path.endsWith("/rpc/cancel_invitation"))?.body).toEqual({ p_invitation_id: "i1" });
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});

test.describe("public visitor pass", () => {
  test("shows the pass without login", async ({ page }) => {
    await mockBackend(page, {
      rpc: { get_pass: { compound_name_ar: "مجمع المحيا السكني", compound_name_en: "Mohaya Compound", maps_url: "https://maps.google.com/?q=24.7,46.6",
        visitor_name: "Khalid Guest Test", villa_number: "12", valid_from: at(30), valid_until: at(270), status: "active" } },
    });
    await page.addInitScript(() => localStorage.setItem("mohaya.lang", "en"));
    await page.goto(`/pass/${TOKEN}`);
    await expect(page.getByText("Khalid Guest Test")).toBeVisible();
    await expect(page.getByRole("img", { name: /Visitor pass/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Directions to the compound" })).toHaveAttribute("href", /maps\.google\.com/);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("unknown link shows a clear message", async ({ page }) => {
    await mockBackend(page, { rpc: { get_pass: null } });
    await page.addInitScript(() => localStorage.setItem("mohaya.lang", "en"));
    await page.goto(`/pass/${TOKEN}`);
    await expect(page.getByText("This link is not valid.")).toBeVisible();
    await expect(page.getByRole("img", { name: /Visitor pass/ })).toHaveCount(0);
  });
});

test.describe("guard visitor entry", () => {
  const valid = { result: "valid", invitation: { id: "i1", visitor_name: "Khalid Guest Test", villa_number: "12", valid_from: at(-10), valid_until: at(230) } };

  test("manual code → valid → confirm entry", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    const calls = await mockBackend(page, {
      role: "SECURITY_GUARD",
      rpc: { gate_requests: [], validate_pass: valid, check_in_visitor: { visit_id: "v1", visitor_name: "Khalid Guest Test", villa_number: "12", checked_in_at: at(0) } },
    });
    await page.goto("/guard/visitor");
    await page.getByLabel("Or enter the pass link or code").fill(`https://mohaya.example/pass/${TOKEN}`);
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Valid invitation" })).toBeVisible();
    expect(calls.find((c) => c.path.endsWith("/rpc/validate_pass"))?.body).toMatchObject({ p_token: TOKEN });
    await page.getByRole("button", { name: "Confirm entry" }).click();
    await expect(page.getByText("Khalid Guest Test checked in • Villa 12")).toBeVisible();
    const body = calls.find((c) => c.path.endsWith("/rpc/check_in_visitor"))?.body as Record<string, string>;
    expect(body.p_token).toBe(TOKEN);
    expect(body.p_client_request_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("expired pass cannot be confirmed", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    await mockBackend(page, { role: "SECURITY_GUARD", rpc: { gate_requests: [], validate_pass: { ...valid, result: "expired" } } });
    await page.goto("/guard/visitor");
    await page.getByLabel("Or enter the pass link or code").fill(TOKEN);
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Invitation expired" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm entry" })).toHaveCount(0);
  });

  test("reused pass: server refusal is shown, not a fake success", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    await mockBackend(page, { role: "SECURITY_GUARD", rpc: { gate_requests: [], validate_pass: valid } });
    await page.route("http://mock.invalid/rest/v1/rpc/check_in_visitor", (r) => r.fulfill(rpcErr("PASS_USED")));
    await page.goto("/guard/visitor");
    await page.getByLabel("Or enter the pass link or code").fill(TOKEN);
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await page.getByRole("button", { name: "Confirm entry" }).click();
    await expect(page.getByText("This invitation was already used.")).toBeVisible();
    await expect(page.getByText(/checked in • Villa/)).toHaveCount(0);
  });

  test("walk-in: request approval and admit once approved", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    const calls = await mockBackend(page, {
      role: "SECURITY_GUARD",
      rpc: {
        request_gate_approval: { id: "g9" },
        gate_requests: [{ id: "g2", visitor_name: "Omar Walk-in Test", villa_number: "41", status: "active", created_at: at(-6) }],
        admit_gate_request: { visit_id: "v2", visitor_name: "Omar Walk-in Test", villa_number: "41", checked_in_at: at(0) },
      },
    });
    await page.goto("/guard/visitor");
    await page.getByRole("button", { name: "Visitor without invitation" }).click();
    await page.getByLabel("Villa number").fill("27");
    await page.getByLabel("Visitor name").fill("Sami Walk-in Test");
    await page.getByRole("button", { name: "Send request" }).click();
    await expect.poll(() => calls.find((c) => c.path.endsWith("/rpc/request_gate_approval"))?.body)
      .toMatchObject({ p_villa_number: "27", p_visitor_name: "Sami Walk-in Test" });
    await page.getByRole("button", { name: "Admit" }).click();
    await expect(page.getByText("Omar Walk-in Test checked in • Villa 41")).toBeVisible();
    expect(calls.find((c) => c.path.endsWith("/rpc/admit_gate_request"))?.body).toMatchObject({ p_invitation_id: "g2" });
  });
});
