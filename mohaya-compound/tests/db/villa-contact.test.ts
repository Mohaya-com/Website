import { describe, expect, it } from "vitest";
import { as, expectPgError, IDS, scenario } from "./helpers";

describe("guard villa contact lookup", () => {
  it("shows the guard the active residents of a villa and audits the lookup", async () => {
    await scenario(async (step, raw) => {
      const r = (await step({ id: IDS.guard }, (q) => q("select public.guard_villa_contact($1, ' 12 ') as r", [IDS.compound]))) as { rows: { r: { villa_number: string; residents: { full_name: string; mobile: string; is_primary: boolean }[] } }[] };
      expect(r.rows[0]!.r.villa_number).toBe("12");
      expect(r.rows[0]!.r.residents[0]).toMatchObject({ full_name: "سارة التجريبية", mobile: "+966500000012", is_primary: true });
      const a = (await raw("select actor_id, details from public.audit_logs where action = 'villa.contact_viewed' order by seq desc limit 1")).rows[0]!;
      expect(a).toMatchObject({ actor_id: IDS.guard, details: { villa: "12" } });
    });
  });

  it("does not list pending or suspended residents", async () => {
    await scenario(async (step) => {
      for (const villa of ["45", "60"]) {
        const r = (await step({ id: IDS.guard }, (q) => q("select public.guard_villa_contact($1, $2) as r", [IDS.compound, villa]))) as { rows: { r: { residents: unknown[] } }[] };
        expect(r.rows[0]!.r.residents).toEqual([]);
      }
    });
  });

  it("rejects unknown villas, residents, admins and anon", async () => {
    await as({ id: IDS.guard }, (q) => expectPgError(q("select public.guard_villa_contact($1, '9999')", [IDS.compound]), /VILLA_NOT_FOUND/));
    await as({ id: IDS.resident12 }, (q) => expectPgError(q("select public.guard_villa_contact($1, '27')", [IDS.compound]), /FORBIDDEN/));
    await as({ id: IDS.admin, aal: "aal2" }, (q) => expectPgError(q("select public.guard_villa_contact($1, '27')", [IDS.compound]), /FORBIDDEN/));
    await as("anon", (q) => expectPgError(q("select public.guard_villa_contact($1, '27')", [IDS.compound]), /permission denied/));
  });

  it("returns the compound map link in my_context", async () => {
    const r = await as({ id: IDS.resident12 }, (q) => q("select public.my_context() -> 'memberships' -> 0 ->> 'maps_url' as u"));
    expect(r.rows[0]!.u).toMatch(/^https:\/\//);
  });
});
