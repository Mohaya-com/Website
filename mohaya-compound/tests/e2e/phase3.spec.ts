import { expect, test } from "@playwright/test";
import { dashboards, horizontalOverflow, mockBackend, setLang, signIn, type MockCall } from "./mock-backend";

test.describe("public pages", () => {
  for (const lang of ["ar", "en"] as const) {
    for (const path of ["/", "/login", "/register"]) {
      test(`${path} fits the screen (${lang})`, async ({ page }) => {
        await setLang(page, lang);
        await page.goto(path);
        await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
      });
    }
  }

  test("home links into the login page with the chosen role", async ({ page }) => {
    await setLang(page, "en");
    await page.goto("/login?role=guard");
    await expect(page.getByRole("radio", { name: "Security guard" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByLabel("Employee ID or username")).toBeVisible();
  });
});

test.describe("login", () => {
  test("validates empty fields before calling the server", async ({ page }) => {
    await setLang(page, "en");
    const calls = await mockBackend(page);
    await page.goto("/login");
    await page.getByRole("button", { name: "Log in", exact: true }).last().click();
    await expect(page.getByText("This field is required").first()).toBeVisible();
    expect(calls.filter((c) => c.path.includes("auth-login"))).toHaveLength(0);
  });

  test("shows a generic error and clears the password on bad credentials", async ({ page }) => {
    await setLang(page, "en");
    await mockBackend(page, { functions: { "auth-login": { status: 401, json: { error: "INVALID_CREDENTIALS" } } } });
    await page.goto("/login?role=resident");
    await page.getByLabel("Villa number").fill("12");
    await page.getByRole("textbox", { name: "Password", exact: true }).fill("wrong-pass1");
    await page.getByRole("button", { name: "Log in", exact: true }).last().click();
    await expect(page.getByText("The login details are incorrect.")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Password", exact: true })).toHaveValue("");
  });

  test("resident signs in and lands on the resident dashboard", async ({ page }) => {
    await setLang(page, "en");
    const calls = await mockBackend(page, {
      role: "RESIDENT",
      functions: { "auth-login": { status: 200, json: { session: { access_token: fakeToken(), refresh_token: "r" }, mfa_required: false } } },
    });
    await page.goto("/login?role=resident");
    await page.getByLabel("Villa number").fill("12");
    await page.getByRole("textbox", { name: "Password", exact: true }).fill("Mohaya!2026");
    await page.getByRole("button", { name: "Log in", exact: true }).last().click();
    await expect(page).toHaveURL(/\/resident$/);
    await expect(page.getByRole("heading", { name: "Welcome, Sara" })).toBeVisible();
    const sent = calls.find((c) => c.path.includes("auth-login"))?.body as Record<string, string>;
    expect(sent).toMatchObject({ role: "RESIDENT", identifier: "12" });
  });

  test("admin without two-step verification is sent to the MFA page", async ({ page }) => {
    await signIn(page, "ADMIN", "en", "aal1");
    await mockBackend(page, { role: "ADMIN", aal: "aal1" });
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/mfa$/);
  });
});

test.describe("registration", () => {
  test("checks the form and shows the pending screen", async ({ page }) => {
    await setLang(page, "en");
    const calls = await mockBackend(page, { functions: { "auth-register": { status: 201, json: { status: "pending" } } } });
    await page.goto("/register");
    await page.getByRole("button", { name: "Submit request" }).click();
    await expect(page.getByText("You must accept the privacy policy.")).toBeVisible();

    await page.getByLabel("Villa number").fill("45");
    await page.getByLabel("Full name").fill("Noura Test Resident");
    await page.getByLabel("Mobile number").fill("0500000045");
    await page.getByLabel("National ID or Iqama number").fill("9000000045");
    await page.getByRole("textbox", { name: "Password", exact: true }).fill("Mohaya!2026");
    await page.getByLabel("Confirm password").fill("Mohaya!2026");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Submit request" }).click();
    await expect(page.getByRole("heading", { name: "Request received" })).toBeVisible();
    expect(calls.some((c) => c.path.includes("auth-register"))).toBe(true);
  });
});

test.describe("route protection", () => {
  test("signed-out user is sent to login for the right role", async ({ page }) => {
    await setLang(page, "en");
    await mockBackend(page);
    await page.goto("/guard");
    await expect(page).toHaveURL(/\/login\?role=guard/);
  });

  test("a resident cannot open the admin area", async ({ page }) => {
    await signIn(page, "RESIDENT");
    await mockBackend(page, { role: "RESIDENT" });
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/resident$/);
  });
});

test.describe("dashboards", () => {
  test("resident confirms a delivery", async ({ page }) => {
    await signIn(page, "RESIDENT");
    const calls = await mockBackend(page, { role: "RESIDENT", rpc: {
      respond_to_delivery: null,
      // After the resident answers, the server reports the stored response on reload.
      resident_dashboard: (calls: MockCall[]) => {
        const base = dashboards().resident_dashboard as { active_deliveries: { response: string | null }[] };
        const answered = calls.some((c) => c.path.endsWith("/rpc/respond_to_delivery"));
        return { ...base, active_deliveries: base.active_deliveries.map((d) => ({ ...d, response: answered ? "received" : null })) };
      },
    } });
    await page.goto("/resident");
    await expect(page.getByText("A delivery worker has entered the compound")).toBeVisible();
    await page.getByRole("button", { name: "Order received" }).click();
    await expect(page.getByText("Receipt confirmed.")).toBeVisible();
    const call = calls.find((c) => c.path.endsWith("/rpc/respond_to_delivery"));
    expect(call?.body).toEqual({ p_visit_id: "d1", p_response: "received" });
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test("guard checks a visitor out with one tap", async ({ page }) => {
    await signIn(page, "SECURITY_GUARD");
    const calls = await mockBackend(page, { role: "SECURITY_GUARD", rpc: { check_out_visit: { duration_minutes: 8, missing_confirmation: true } } });
    await page.goto("/guard");
    await expect(page.getByText("Ahmed Delivery Test")).toBeVisible();
    await page.getByRole("button", { name: "Check out" }).first().click();
    await expect(page.getByText(/checked out • 8 min/)).toBeVisible();
    expect(calls.find((c) => c.path.endsWith("/rpc/check_out_visit"))?.body).toEqual({ p_visit_id: "v1" });
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  for (const lang of ["ar", "en"] as const) {
    test(`admin dashboard shows KPIs and pending registrations (${lang})`, async ({ page }) => {
      await signIn(page, "ADMIN", lang);
      await mockBackend(page, { role: "ADMIN" });
      await page.goto("/admin");
      await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
      await expect(page.getByText("Noura Test")).toBeVisible();
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    });
  }
});

function fakeToken() {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "HS256" })}.${b64({ sub: "11111111-0000-4000-8000-000000000012", aal: "aal1", role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
}
