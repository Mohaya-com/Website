import { describe, expect, it } from "vitest";
import { as, expectPgError, IDS } from "./helpers";

const resolve = (role: string, ident: string) =>
  as("service", async (q) => (await q("select user_id, status from public.resolve_login('mohaya', $1, $2)", [role, ident])).rows);

describe("login identifier resolution", () => {
  it("resolves a villa number to its primary resident", async () => {
    expect(await resolve("RESIDENT", "12")).toEqual([{ user_id: IDS.resident12, status: "active" }]);
    expect(await resolve("RESIDENT", " 12 ")).toEqual([{ user_id: IDS.resident12, status: "active" }]);
  });

  it("resolves a villa with a pending registration to the registrant", async () => {
    expect(await resolve("RESIDENT", "45")).toEqual([{ user_id: IDS.pending45, status: "pending" }]);
  });

  it("returns the suspended status so the function can refuse after password check", async () => {
    expect(await resolve("RESIDENT", "60")).toEqual([{ user_id: IDS.suspended60, status: "suspended" }]);
  });

  it("returns nothing for unknown villa or wrong role", async () => {
    expect(await resolve("RESIDENT", "999")).toEqual([]);
    expect(await resolve("RESIDENT", "admin.demo")).toEqual([]);
    expect(await resolve("ADMIN", "guard.demo")).toEqual([]);
    expect(await resolve("SECURITY_GUARD", "admin.demo")).toEqual([]);
  });

  it("resolves guards by employee ID or username, case-insensitively", async () => {
    expect(await resolve("SECURITY_GUARD", "g-1001")).toEqual([{ user_id: IDS.guard, status: "active" }]);
    expect(await resolve("SECURITY_GUARD", "Guard.Demo")).toEqual([{ user_id: IDS.guard, status: "active" }]);
    expect(await resolve("ADMIN", "ADMIN.DEMO")).toEqual([{ user_id: IDS.admin, status: "active" }]);
  });

  it("is not callable by clients", async () => {
    await as("anon", (q) => expectPgError(q("select * from public.resolve_login('mohaya','RESIDENT','12')"), /permission denied/));
    await as({ id: IDS.resident12 }, (q) => expectPgError(q("select * from public.resolve_login('mohaya','RESIDENT','12')"), /permission denied/));
  });
});

describe("rate limiting", () => {
  it("allows N hits per window then blocks", async () => {
    await as("service", async (q) => {
      const results: boolean[] = [];
      for (let i = 0; i < 7; i++) {
        results.push((await q("select public.rate_limit_hit('test:ip:1', 5, 900) ok")).rows[0].ok);
      }
      expect(results).toEqual([true, true, true, true, true, false, false]);
      await q("select public.rate_limit_reset('test:ip:1')");
      expect((await q("select public.rate_limit_hit('test:ip:1', 5, 900) ok")).rows[0].ok).toBe(true);
    });
  });

  it("is not callable by clients", async () => {
    await as("anon", (q) => expectPgError(q("select public.rate_limit_hit('x', 1, 1)"), /permission denied/));
  });
});

describe("session context", () => {
  it("returns role and villa for a resident", async () => {
    const ctx = await as({ id: IDS.resident12 }, async (q) => (await q("select public.my_context() c")).rows[0].c);
    expect(ctx.profile.full_name).toBe("سارة التجريبية");
    expect(ctx.memberships).toHaveLength(1);
    expect(ctx.memberships[0]).toMatchObject({ role: "RESIDENT", villa_number: "12", compound_slug: "mohaya" });
    expect(JSON.stringify(ctx)).not.toMatch(/hmac|cipher/);
  });

  it("returns no membership for a suspended account", async () => {
    const ctx = await as({ id: IDS.suspended60 }, async (q) => (await q("select public.my_context() c")).rows[0].c);
    expect(ctx.profile.status).toBe("suspended");
  });
});
