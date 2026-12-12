import { describe, expect, it } from "vitest";
import { as, expectPgError, IDS, scenario, type Q, type Who } from "./helpers";

type Step = (who: Who, f: (q: Q) => Promise<unknown>) => Promise<unknown>;
const d = async <T>(p: Promise<unknown>) => ((await p) as { rows: { d: T }[] }).rows[0]!.d;
const ADMIN: Who = { id: IDS.admin, aal: "aal2" };
const R12: Who = { id: IDS.resident12 };

async function create(step: Step, opts: { cat?: string; desc?: string; priority?: string; crid?: string; who?: Who } = {}) {
  return d<{ id: string; reference: string }>(step(opts.who ?? R12, (q) =>
    q("select public.create_maintenance_request($1, $2, $3::public.maintenance_priority, null, $4) d",
      [opts.cat ?? "plumbing", opts.desc ?? "تسريب تحت مغسلة المطبخ", opts.priority ?? "normal", opts.crid ?? null])));
}
const tech = async (raw: Q, name: string) => (await raw("select id from public.maintenance_technicians where full_name = $1", [name])).rows[0].id as string;
const status = async (raw: Q, id: string) => (await raw("select status from public.maintenance_requests where id = $1", [id])).rows[0].status as string;

describe("maintenance requests (resident)", () => {
  it("creates a request with reference, history and admin notification; idempotent per request id", async () => {
    await scenario(async (step, raw) => {
      const crid = "40000000-0000-4000-8000-000000000001";
      const a = await create(step, { crid, priority: "urgent" });
      expect(a.reference).toMatch(/^MR-\d{4}-\d{5}$/);
      expect(await create(step, { crid })).toEqual(a);
      const row = (await raw("select contact_name, villa_id, status, priority from public.maintenance_requests where id = $1", [a.id])).rows[0];
      expect(row).toMatchObject({ status: "submitted", priority: "urgent" });
      expect(row.contact_name.length).toBeGreaterThan(2);
      expect((await raw("select count(*)::int n from public.maintenance_history where request_id = $1", [a.id])).rows[0].n).toBe(1);
      expect((await raw("select count(*)::int n from public.notifications where dedupe_key = $1", [`maintenance-created:${a.id}`])).rows[0].n).toBeGreaterThan(0);
      const mine = await d<{ id: string; category: string }[]>(step(R12, (q) => q("select public.my_maintenance_requests() d")));
      expect(mine.find((r) => r.id === a.id)?.category).toBe("plumbing");
    });
  });

  it("validates category and description; guards and other villas have no access", async () => {
    await scenario(async (step) => {
      await expectPgError(create(step, { cat: "roofing" }), /CATEGORY_NOT_FOUND/);
      await expectPgError(create(step, { desc: "x".repeat(1001) }), /DESCRIPTION_TOO_LONG/);
      expect((await create(step, { desc: "" })).id).toBeTruthy();
      await expectPgError(create(step, { who: { id: IDS.guard } }), /FORBIDDEN/);
      const a = await create(step);
      await expectPgError(step({ id: IDS.resident27 }, (q) => q("select public.maintenance_request_detail($1)", [a.id])), /NOT_FOUND/);
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.maintenance_request_detail($1)", [a.id])), /NOT_FOUND/);
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.admin_maintenance_list($1)", [IDS.compound])), /FORBIDDEN/);
      await expectPgError(step({ id: IDS.admin, aal: "aal1" }, (q) => q("select public.admin_maintenance_list($1)", [IDS.compound])), /FORBIDDEN/);
    });
    await as("anon", (q) => expectPgError(q("select public.my_maintenance_requests()"), /permission denied/));
  });

  it("resident can cancel only early; cannot confirm before completion", async () => {
    await scenario(async (step, raw) => {
      const a = await create(step);
      await expectPgError(step(R12, (q) => q("select public.resident_maintenance_action($1, 'confirm')", [a.id])), /INVALID_TRANSITION/);
      await step(R12, (q) => q("select public.resident_maintenance_action($1, 'cancel')", [a.id]));
      expect(await status(raw, a.id)).toBe("cancelled");
      await expectPgError(step(R12, (q) => q("select public.resident_maintenance_action($1, 'cancel')", [a.id])), /INVALID_TRANSITION/);
    });
  });
});

describe("maintenance workflow (admin)", () => {
  it("full flow: accept → assign + schedule → in progress → completed → resident confirms → closed → rated", async () => {
    await scenario(async (step, raw) => {
      const a = await create(step, { cat: "air_conditioning", desc: "المكيف لا يبرد" });
      const list = await d<{ id: string }[]>(step(ADMIN, (q) => q("select public.admin_maintenance_list($1, 'new') d", [IDS.compound])));
      expect(list.map((r) => r.id)).toContain(a.id);

      await step(ADMIN, (q) => q("select public.update_maintenance_status($1, 'accepted')", [a.id]));
      await expectPgError(step(ADMIN, (q) => q("select public.update_maintenance_status($1, 'in_progress')", [a.id])), /NO_TECHNICIAN|INVALID_TRANSITION/);
      const t = await tech(raw, "فني التكييف التجريبي");
      const res = await d<{ pass_token: string | null }>(step(ADMIN, (q) => q("select public.assign_maintenance($1, $2, now() + interval '2 hours', true) d", [a.id, t])));
      expect(await status(raw, a.id)).toBe("scheduled");
      expect(res.pass_token).toMatch(/^[A-Za-z0-9_-]{43}$/);

      // Internal notes stay hidden from the resident
      await step(ADMIN, (q) => q("select public.add_maintenance_note($1, 'قطعة غيار مطلوبة', true)", [a.id]));
      const residentView = await d<{ history: { is_internal: boolean }[]; technician: { mobile: string | null }; contact_mobile: string | null; allowed: string[] }>(
        step(R12, (q) => q("select public.maintenance_request_detail($1) d", [a.id])));
      expect(residentView.history.some((h) => h.is_internal)).toBe(false);
      expect(residentView.technician.mobile).toBeNull();
      expect(residentView.allowed).toEqual([]);
      const adminView = await d<{ history: { is_internal: boolean }[]; technician: { mobile: string | null }; pass_token: string }>(
        step(ADMIN, (q) => q("select public.maintenance_request_detail($1) d", [a.id])));
      expect(adminView.history.some((h) => h.is_internal)).toBe(true);
      expect(adminView.technician.mobile).toMatch(/^\+9665/);
      expect(adminView.pass_token).toBe(res.pass_token);

      await step(ADMIN, (q) => q("select public.update_maintenance_status($1, 'in_progress')", [a.id]));
      await step(ADMIN, (q) => q("select public.update_maintenance_status($1, 'completed', 'تم الإصلاح')", [a.id]));
      await expectPgError(step(ADMIN, (q) => q("select public.update_maintenance_status($1, 'resident_confirmed')", [a.id])), /INVALID_TRANSITION/);
      await expectPgError(step(R12, (q) => q("select public.rate_maintenance($1, 5)", [a.id])), /INVALID_TRANSITION/);
      await step(R12, (q) => q("select public.resident_maintenance_action($1, 'confirm')", [a.id]));
      await step(ADMIN, (q) => q("select public.update_maintenance_status($1, 'closed')", [a.id]));
      await expectPgError(step(R12, (q) => q("select public.rate_maintenance($1, 6)", [a.id])), /INVALID_RATING/);
      await step(R12, (q) => q("select public.rate_maintenance($1, 5, 'ممتاز')", [a.id]));
      await expectPgError(step(R12, (q) => q("select public.rate_maintenance($1, 4)", [a.id])), /ALREADY_RATED/);

      const hist = (await raw("select to_status from public.maintenance_history where request_id = $1 order by created_at, id", [a.id])).rows.map((r) => r.to_status);
      expect(hist).toEqual(expect.arrayContaining(["submitted", "accepted", "assigned", "scheduled", "in_progress", "completed", "resident_confirmed", "closed"]));
      // Closing cancels the technician pass
      expect((await raw("select status from public.visitor_invitations where maintenance_request_id = $1", [a.id])).rows[0].status).toBe("cancelled");
      const notes = (await raw("select event from public.notifications where params->>'reference' = $1", [(await raw("select reference from public.maintenance_requests where id=$1", [a.id])).rows[0].reference])).rows.map((r) => r.event);
      expect(notes).toEqual(expect.arrayContaining(["maintenance_accepted", "maintenance_scheduled", "maintenance_completed"]));
    });
  });

  it("resident reopens with a note; invalid jumps are refused", async () => {
    await scenario(async (step, raw) => {
      const a = await create(step);
      await expectPgError(step(ADMIN, (q) => q("select public.update_maintenance_status($1, 'completed')", [a.id])), /INVALID_TRANSITION/);
      const t = await tech(raw, "فني السباكة التجريبي");
      await step(ADMIN, (q) => q("select public.assign_maintenance($1, $2)", [a.id, t])); // auto-accepts
      expect(await status(raw, a.id)).toBe("assigned");
      await step(ADMIN, (q) => q("select public.update_maintenance_status($1, 'in_progress')", [a.id]));
      await step(ADMIN, (q) => q("select public.update_maintenance_status($1, 'completed')", [a.id]));
      await expectPgError(step(R12, (q) => q("select public.resident_maintenance_action($1, 'reopen')", [a.id])), /NOTE_REQUIRED/);
      await step(R12, (q) => q("select public.resident_maintenance_action($1, 'reopen', 'ما زال التسريب موجودًا')", [a.id]));
      expect(await status(raw, a.id)).toBe("reopened");
      const overdueFilter = await d<unknown[]>(step(ADMIN, (q) => q("select public.admin_maintenance_list($1, 'new') d", [IDS.compound])));
      expect(JSON.stringify(overdueFilter)).toContain(a.id);
    });
  });

  it("gate pass for an external technician is admitted by the guard as a maintenance visit, once", async () => {
    await scenario(async (step, raw) => {
      const a = await create(step, { cat: "air_conditioning" });
      const t = await tech(raw, "فني التكييف التجريبي");
      const { pass_token } = await d<{ pass_token: string }>(step(ADMIN, (q) => q("select public.assign_maintenance($1, $2, now(), true) d", [a.id, t])));
      const v = await d<{ result: string; invitation: { visitor_name: string; villa_number: string } }>(step({ id: IDS.guard }, (q) => q("select public.validate_pass($1, $2) d", [IDS.compound, pass_token])));
      expect(v.result).toBe("valid");
      expect(v.invitation).toMatchObject({ visitor_name: "فني التكييف التجريبي", villa_number: "12" });
      await step({ id: IDS.guard }, (q) => q("select public.check_in_visitor($1, $2)", [IDS.compound, pass_token]));
      const visit = (await raw("select kind, maintenance_request_id from public.access_visits where maintenance_request_id = $1", [a.id])).rows[0];
      expect(visit.kind).toBe("maintenance");
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.check_in_visitor($1, $2)", [IDS.compound, pass_token])), /PASS_USED/);
      // Technician passes do not show up in the resident's visitor list
      const inv = await d<{ upcoming: unknown[]; past: unknown[] }>(step(R12, (q) => q("select public.my_invitations() d")));
      expect(JSON.stringify(inv)).not.toContain("فني التكييف");
    });
  });

  it("technicians: list with open jobs, create, validate, deactivate; residents cannot", async () => {
    await scenario(async (step) => {
      const before = await d<unknown[]>(step(ADMIN, (q) => q("select public.list_technicians($1) d", [IDS.compound])));
      const { id } = await d<{ id: string }>(step(ADMIN, (q) => q("select public.save_technician($1, null, 'Test Tiler', '+966500000909', 'tiling', true, true) d", [IDS.compound])));
      await expectPgError(step(ADMIN, (q) => q("select public.save_technician($1, null, 'Bad Phone', '0500', null, false, true)", [IDS.compound])), /INVALID_MOBILE/);
      await step(ADMIN, (q) => q("select public.save_technician($1, $2, 'Test Tiler', null, 'tiling', true, false)", [IDS.compound, id]));
      const after = await d<{ id: string; is_active: boolean; open_jobs: number }[]>(step(ADMIN, (q) => q("select public.list_technicians($1) d", [IDS.compound])));
      expect(after.length).toBe(before.length + 1);
      expect(after.find((x) => x.id === id)).toMatchObject({ is_active: false, open_jobs: 0 });
      const a = await create(step);
      await expectPgError(step(ADMIN, (q) => q("select public.assign_maintenance($1, $2)", [a.id, id])), /TECHNICIAN_NOT_FOUND/);
      await expectPgError(step(R12, (q) => q("select public.list_technicians($1)", [IDS.compound])), /FORBIDDEN/);
    });
  });

  it("attachments: only the villa's resident, right path, max 3", async () => {
    await scenario(async (step) => {
      const a = await create(step);
      const path = (n: number) => `${IDS.compound}/${a.id}/5000000${n}-0000-4000-8000-000000000000.jpg`;
      for (const n of [1, 2, 3]) await step(R12, (q) => q("select public.add_maintenance_attachment($1, $2, 'image/jpeg', 1000)", [a.id, path(n)]));
      await expectPgError(step(R12, (q) => q("select public.add_maintenance_attachment($1, $2, 'image/jpeg', 1000)", [a.id, path(4)])), /TOO_MANY_PHOTOS/);
      await expectPgError(step({ id: IDS.resident27 }, (q) => q("select public.add_maintenance_attachment($1, $2, 'image/jpeg', 1000)", [a.id, path(5)])), /NOT_FOUND/);
      await expectPgError(step(R12, (q) => q("select public.add_maintenance_attachment($1, $2, 'image/svg+xml', 1000)", [a.id, path(7)])), /INVALID_FILE|TOO_MANY_PHOTOS/);
      const b = await create(step, { desc: "مشكلة أخرى للاختبار" });
      await expectPgError(step(R12, (q) => q("select public.add_maintenance_attachment($1, $2, 'image/svg+xml', 1000)", [b.id, `${IDS.compound}/${b.id}/x.svg`])), /INVALID_FILE/);
      await expectPgError(step(R12, (q) => q("select public.add_maintenance_attachment($1, $2, 'image/jpeg', 6000000)", [b.id, `${IDS.compound}/${b.id}/x.jpg`])), /INVALID_FILE/);
      await expectPgError(step(R12, (q) => q("select public.add_maintenance_attachment($1, $2, 'image/jpeg', 1000)", [b.id, path(6)])), /INVALID_PATH/);
      const detail = await d<{ attachments: { path: string }[] }>(step(R12, (q) => q("select public.maintenance_request_detail($1) d", [a.id])));
      expect(detail.attachments).toHaveLength(3);
    });
  });
});
