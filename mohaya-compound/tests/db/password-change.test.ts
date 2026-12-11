import { describe, expect, it } from "vitest";
import { as, expectPgError, IDS, scenario } from "./helpers";

describe("password change audit", () => {
  it("records the change for the user's compound, without any password data", async () => {
    await scenario(async (_step, raw) => {
      await raw("select public.log_password_change($1)", [IDS.resident12]);
      const row = (await raw("select compound_id, action, entity_id, details from public.audit_logs where action = 'account.password_changed' order by created_at desc limit 1")).rows[0]!;
      expect(row).toMatchObject({ compound_id: IDS.compound, entity_id: IDS.resident12, details: {} });
    });
  });

  it("is only callable by the server function", async () => {
    for (const who of [{ id: IDS.resident12 }, { id: IDS.admin, aal: "aal2" as const }, "anon" as const]) {
      await as(who, (q) => expectPgError(q("select public.log_password_change($1)", [IDS.resident12]), /permission denied/));
    }
  });
});
