import type { Page, Route } from "@playwright/test";
import { appendFileSync, mkdirSync } from "node:fs";

/**
 * Synthetic stand-in for Supabase during UI end-to-end tests. The e2e build points
 * VITE_SUPABASE_URL at http://mock.invalid, and every request to it is answered here.
 * Real authorization (RLS, RPC checks) is covered by the database tests in tests/db.
 */
export const MOCK_URL = "http://mock.invalid";
const COMPOUND = "00000000-0000-4000-8000-000000000001";

export type MockRole = "RESIDENT" | "SECURITY_GUARD" | "ADMIN";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

export function fakeJwt(sub: string, aal: "aal1" | "aal2") {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, aal, role: "authenticated", exp })}.sig`;
}

const USERS: Record<MockRole, { id: string; name: string; villa: string | null }> = {
  RESIDENT: { id: "11111111-0000-4000-8000-000000000012", name: "Sara Test", villa: "12" },
  SECURITY_GUARD: { id: "22222222-0000-4000-8000-000000000001", name: "Gate Guard Test", villa: null },
  ADMIN: { id: "33333333-0000-4000-8000-000000000001", name: "Admin Test", villa: null },
};

export function myContext(role: MockRole, aal: "aal1" | "aal2" = "aal2") {
  const u = USERS[role];
  return {
    profile: { id: u.id, full_name: u.name, mobile: null, status: "active", preferred_language: "en", national_id_last4: null },
    memberships: [{
      compound_id: COMPOUND, compound_slug: "mohaya", compound_name_ar: "مجمع المحيا السكني", compound_name_en: "Mohaya Compound",
      role, villa_id: u.villa ? "v" + u.villa : null, villa_number: u.villa, is_primary: role === "RESIDENT",
    }],
    registration: null,
    aal,
  };
}

export function dashboards() {
  return {
    resident_dashboard: {
      active_deliveries: [{ id: "d1", visitor_name: "Ahmed Delivery Test", checked_in_at: iso(3), response: null }],
      expected_visitors: 2, visitors_inside: 0, open_maintenance: 1, unread_notifications: 3,
    },
    guard_dashboard: {
      inside: [
        { id: "v1", kind: "delivery", visitor_name: "Ahmed Delivery Test", villa_number: "12", checked_in_at: iso(8), confirmed: null, warning: 15, escalation: 25 },
        { id: "v2", kind: "visitor", visitor_name: "Khalid Guest Test", villa_number: "27", checked_in_at: iso(65), confirmed: null, warning: 240, escalation: 480 },
      ],
      expected_today: 5,
      open_alerts: [{ id: "al1", kind: "visit_overdue", villa_number: "88", created_at: iso(5) }],
    },
    admin_dashboard: {
      total_villas: 120, registered_villas: 86, active_residents: 91, pending_registrations: 1, visitors_today: 14,
      deliveries_today: 37, inside_now: 2, overdue_now: 0, avg_delivery_minutes: 11.4, open_maintenance: 9,
      completed_maintenance: 142, urgent_maintenance: 2, satisfaction: 4.6, open_alerts: 1,
      pending_list: [{ id: "p1", full_name: "Noura Test", villa_number: "45", mobile: "+966500000045", submitted_at: iso(180) }],
    },
  } as Record<string, unknown>;
}

export interface MockCall { path: string; body: unknown }

/** Makes a mocked RPC fail like app.fail(code) does. */
export const rpcError = (code: string) => ({ __error: code });

/** Installs the mock and returns the list of calls the app made (for assertions). */
export async function mockBackend(page: Page, opts: { role?: MockRole; aal?: "aal1" | "aal2"; functions?: Record<string, { status: number; json: unknown }>; rpc?: Record<string, unknown | ((calls: MockCall[]) => unknown)>; passkeys?: unknown[] } = {}) {
  const calls: MockCall[] = [];
  const role = opts.role ?? "RESIDENT";
  // The preview server sends the production CSP; any violation is logged and checked by tests/e2e/csp.spec.ts.
  page.on("console", (m) => {
    if (/Content Security Policy|Refused to (load|execute|connect|create|apply)/.test(m.text())) {
      mkdirSync("test-results", { recursive: true });
      appendFileSync("test-results/csp-violations.log", `${page.url()} :: ${m.text()}\n`);
    }
  });
  const rpc: Record<string, unknown> = { ...dashboards(), ...opts.rpc };
  await page.route(`${MOCK_URL}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    let body: unknown = null;
    try { body = req.postDataJSON(); } catch { body = req.postData(); }
    calls.push({ path: url.pathname, body });
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors() });

    const fn = url.pathname.match(/^\/functions\/v1\/([\w-]+)/)?.[1];
    if (fn && opts.functions?.[fn]) return route.fulfill({ status: opts.functions[fn].status, json: opts.functions[fn].json, headers: cors() });

    if (url.pathname === "/auth/v1/user") {
      const u = USERS[role];
      return route.fulfill({ json: { id: u.id, aud: "authenticated", role: "authenticated", email: `${u.id}@accounts.mohaya.invalid`, app_metadata: {}, user_metadata: {}, created_at: iso(0) }, headers: cors() });
    }
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers: cors() });
    if (url.pathname === "/auth/v1/passkeys" && req.method() === "GET") return route.fulfill({ json: opts.passkeys ?? [], headers: cors() });
    if (url.pathname.startsWith("/auth/v1/passkeys/") && req.method() === "DELETE") return route.fulfill({ status: 204, headers: cors() });

    const name = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)/)?.[1];
    if (name === "my_context") return route.fulfill({ json: myContext(role, opts.aal), headers: cors() });
    if (name && name in rpc) {
      const raw = rpc[name];
      const v = typeof raw === "function" ? raw(calls) : raw;
      if (v && typeof v === "object" && "__error" in v) {
        const code = (v as { __error: string }).__error;
        return route.fulfill({ status: 400, json: { code: "P0001", message: code, hint: code, details: null }, headers: cors() });
      }
      return route.fulfill({ json: v, headers: cors() });
    }
    return route.fulfill({ status: 404, json: { message: "not mocked" }, headers: cors() });
  });
  return calls;
}

/** Starts the page already signed in (as if "remember me" had been ticked). */
export async function signIn(page: Page, role: MockRole, lang: "ar" | "en" = "en", aal: "aal1" | "aal2" = "aal2") {
  const u = USERS[role];
  const session = {
    access_token: fakeJwt(u.id, aal), refresh_token: "r", token_type: "bearer", expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: u.id, aud: "authenticated", role: "authenticated", email: "x@accounts.mohaya.invalid", app_metadata: {}, user_metadata: {}, created_at: iso(0) },
  };
  await page.addInitScript(([l, s]) => {
    localStorage.setItem("mohaya.lang", l);
    localStorage.setItem("mohaya.remember", "1");
    localStorage.setItem("mohaya.auth", s);
  }, [lang, JSON.stringify(session)] as const);
}

export async function setLang(page: Page, lang: "ar" | "en") {
  await page.addInitScript((l) => localStorage.setItem("mohaya.lang", l), lang);
}

export async function horizontalOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

function cors() {
  return { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
}
