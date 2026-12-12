import { describe, expect, it } from "vitest";
import { as, expectPgError, IDS, scenario, type Q, type Who } from "./helpers";

type Step = (who: Who, f: (q: Q) => Promise<unknown>) => Promise<unknown>;
const d = async <T>(p: Promise<unknown>) => ((await p) as { rows: { d: T }[] }).rows[0]!.d;
const MOBILE = "+966500000123";
const soon = "now() + interval '1 hour'";

async function invite(step: Step, opts: { name?: string; mobile?: string; from?: string; hours?: number; crid?: string } = {}) {
  return d<{ id: string; token: string }>(step({ id: IDS.resident12 }, (q) =>
    q(`select public.create_invitation($1, $2, ${opts.from ?? soon}, $3, $4) d`,
      [opts.name ?? "زائر تجريبي", opts.mobile ?? MOBILE, opts.hours ?? 4, opts.crid ?? null])));
}

describe("visitor invitations", () => {
  it("creates an invitation with an opaque token, notifies guards, and lists it as upcoming", async () => {
    await scenario(async (step, raw) => {
      const inv = await invite(step, { name: "Lina Guest Test" });
      expect(inv.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(inv.token).not.toContain("Lina");
      const stored = (await raw("select token_hash, status from public.visitor_invitations where id = $1", [inv.id])).rows[0];
      expect(stored.status).toBe("active");
      expect(stored.token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(stored.token_hash).not.toBe(inv.token);
      const notes = (await raw("select params from public.notifications where dedupe_key = $1", [`invitation-created:${inv.id}`])).rows;
      expect(notes.length).toBe(2); // both active guards
      expect(notes[0].params).toMatchObject({ villa: "12", name: "Lina" });
      const mine = await d<{ upcoming: { id: string; status: string }[] }>(step({ id: IDS.resident12 }, (q) => q("select public.my_invitations() d")));
      expect(mine.upcoming.map((i) => i.id)).toContain(inv.id);
      // Re-sharing gives the same token
      const again = await d<string>(step({ id: IDS.resident12 }, (q) => q("select public.invitation_token($1) d", [inv.id])));
      expect(again).toBe(inv.token);
    });
  });

  it("validates input: name, mobile, validity, past and far-future dates", async () => {
    await scenario(async (step) => {
      await expectPgError(invite(step, { name: "a" }), /NAME_TOO_SHORT/);
      await expectPgError(invite(step, { mobile: "0500000123" }), /INVALID_MOBILE/);
      await expectPgError(invite(step, { hours: 3 }), /INVALID_VALIDITY/);
      await expectPgError(invite(step, { from: "now() - interval '2 hours'" }), /IN_PAST/);
      await expectPgError(invite(step, { from: "now() + interval '40 days'" }), /TOO_FAR/);
    });
  });

  it("prevents duplicate invitations and replays the same client request", async () => {
    await scenario(async (step) => {
      const crid = "30000000-0000-4000-8000-000000000001";
      const a = await invite(step, { crid, from: "date_trunc('minute', now()) + interval '2 hours'" });
      const b = await invite(step, { crid, from: "date_trunc('minute', now()) + interval '2 hours'" });
      expect(b).toEqual(a);
      await expectPgError(invite(step, { from: "date_trunc('minute', now()) + interval '2 hours'" }), /DUPLICATE_INVITATION/);
    });
  });

  it("only residents can invite; other villas cannot read or cancel", async () => {
    await scenario(async (step) => {
      await expectPgError(step({ id: IDS.guard }, (q) => q(`select public.create_invitation('Guard Try', $1, ${soon}, 4)`, [MOBILE])), /FORBIDDEN/);
      await expectPgError(step({ id: IDS.pending45 }, (q) => q(`select public.create_invitation('Pending Try', $1, ${soon}, 4)`, [MOBILE])), /FORBIDDEN/);
      const inv = await invite(step);
      await expectPgError(step({ id: IDS.resident27 }, (q) => q("select public.cancel_invitation($1)", [inv.id])), /NOT_FOUND/);
      await expectPgError(step({ id: IDS.resident27 }, (q) => q("select public.invitation_token($1)", [inv.id])), /NOT_FOUND/);
      const other = await d<{ upcoming: unknown[] }>(step({ id: IDS.resident27 }, (q) => q("select public.my_invitations() d")));
      expect(JSON.stringify(other)).not.toContain(inv.id);
    });
    await as("anon", (q) => expectPgError(q("select public.my_invitations()"), /permission denied/));
  });
});

describe("public pass page", () => {
  it("anon sees only the pass fields; unknown or malformed tokens return null", async () => {
    await scenario(async (step) => {
      const inv = await invite(step, { name: "Pass Visitor Test" });
      const pass = await d<Record<string, unknown>>(step("anon", (q) => q("select public.get_pass($1) d", [inv.token])));
      expect(pass).toMatchObject({ visitor_name: "Pass Visitor Test", villa_number: "12", status: "active" });
      expect(Object.keys(pass).sort()).toEqual(
        ["compound_name_ar", "compound_name_en", "maps_url", "status", "valid_from", "valid_until", "villa_number", "visitor_name"]);
      expect(JSON.stringify(pass)).not.toContain(MOBILE);
      expect(await d(step("anon", (q) => q("select public.get_pass($1) d", ["x".repeat(43)])))).toBeNull();
      expect(await d(step("anon", (q) => q("select public.get_pass($1) d", ["bad token'--"])))).toBeNull();
    });
  });

  it("anon cannot read invitations directly", async () => {
    await as("anon", (q) => expectPgError(q("select * from public.visitor_invitations"), /permission denied/));
  });
});

describe("QR validation and check-in", () => {
  it("valid pass → check-in records entry, notifies the resident, and the QR cannot be reused", async () => {
    await scenario(async (step, raw) => {
      const inv = await invite(step, { name: "Fahad Visitor Test", from: "now()" });
      const v = await d<{ result: string; invitation: { villa_number: string } }>(step({ id: IDS.guard }, (q) => q("select public.validate_pass($1, $2) d", [IDS.compound, inv.token])));
      expect(v.result).toBe("valid");
      expect(v.invitation.villa_number).toBe("12");

      const crid = "30000000-0000-4000-8000-000000000002";
      const visit = await d<{ visit_id: string; villa_number: string }>(step({ id: IDS.guard }, (q) => q("select public.check_in_visitor($1, $2, $3) d", [IDS.compound, inv.token, crid])));
      expect(visit.villa_number).toBe("12");
      const row = (await raw("select status, used_at from public.visitor_invitations where id = $1", [inv.id])).rows[0];
      expect(row.status).toBe("used");
      const notified = (await raw("select count(*)::int n from public.notifications where dedupe_key = $1", [`visitor-arrived:${visit.visit_id}`])).rows[0].n;
      expect(notified).toBeGreaterThan(0);

      // Same request replays; a new scan is refused.
      const replay = await d<{ visit_id: string }>(step({ id: IDS.guard }, (q) => q("select public.check_in_visitor($1, $2, $3) d", [IDS.compound, inv.token, crid])));
      expect(replay.visit_id).toBe(visit.visit_id);
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.check_in_visitor($1, $2)", [IDS.compound, inv.token])), /PASS_USED/);
      const again = await d<{ result: string }>(step({ id: IDS.guard }, (q) => q("select public.validate_pass($1, $2) d", [IDS.compound, inv.token])));
      expect(again.result).toBe("used");
    });
  });

  it("detects expired, cancelled, not-yet-valid and unknown passes", async () => {
    await scenario(async (step, raw) => {
      const expired = await invite(step, { name: "Expired Test", from: "now()" });
      await raw("update public.visitor_invitations set valid_from = now() - interval '5 hours', valid_until = now() - interval '1 hour' where id = $1", [expired.id]);
      const cancelled = await invite(step, { name: "Cancelled Test", mobile: "+966500000124" });
      await step({ id: IDS.resident12 }, (q) => q("select public.cancel_invitation($1)", [cancelled.id]));
      const later = await invite(step, { name: "Later Test", mobile: "+966500000125", from: "now() + interval '1 day'" });

      const check = async (token: string) =>
        (await d<{ result: string }>(step({ id: IDS.guard }, (q) => q("select public.validate_pass($1, $2) d", [IDS.compound, token])))).result;
      expect(await check(expired.token)).toBe("expired");
      expect(await check(cancelled.token)).toBe("cancelled");
      expect(await check(later.token)).toBe("not_yet");
      expect(await check("y".repeat(43))).toBe("not_found");
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.check_in_visitor($1, $2)", [IDS.compound, expired.token])), /PASS_EXPIRED/);
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.check_in_visitor($1, $2)", [IDS.compound, cancelled.token])), /PASS_CANCELLED/);
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.check_in_visitor($1, $2)", [IDS.compound, later.token])), /PASS_NOT_YET/);
      // Rejected scans are audited without the token.
      const audits = (await raw("select details::text t from public.audit_logs where action = 'pass.rejected'")).rows;
      expect(audits.length).toBeGreaterThanOrEqual(4);
      expect(audits.map((a) => a.t).join()).not.toContain(expired.token);

      // The sweep marks lapsed invitations expired.
      const n = await d<number>(step("service", (q) => q("select public.expire_invitations() d")));
      expect(n).toBeGreaterThanOrEqual(1);
      // A used or expired invitation cannot be cancelled.
      await expectPgError(step({ id: IDS.resident12 }, (q) => q("select public.cancel_invitation($1)", [expired.id])), /NOT_CANCELLABLE/);
    });
  });

  it("residents cannot validate or check in passes", async () => {
    await scenario(async (step) => {
      const inv = await invite(step, { from: "now()" });
      await expectPgError(step({ id: IDS.resident12 }, (q) => q("select public.validate_pass($1, $2)", [IDS.compound, inv.token])), /FORBIDDEN/);
      await expectPgError(step({ id: IDS.resident12 }, (q) => q("select public.check_in_visitor($1, $2)", [IDS.compound, inv.token])), /FORBIDDEN/);
    });
    await as({ id: IDS.guard }, (q) => expectPgError(q("select public.expire_invitations()"), /permission denied/));
  });
});

describe("walk-in approval requests", () => {
  it("guard requests, resident approves, guard admits once", async () => {
    await scenario(async (step, raw) => {
      const req = await d<{ id: string }>(step({ id: IDS.guard }, (q) => q("select public.request_gate_approval($1, '12', 'Omar Walk-in Test') d", [IDS.compound])));
      const dup = await d<{ id: string }>(step({ id: IDS.guard }, (q) => q("select public.request_gate_approval($1, '12', 'omar walk-in test') d", [IDS.compound])));
      expect(dup.id).toBe(req.id);
      const note = (await raw("select count(*)::int n from public.notifications where dedupe_key = $1", [`gate-request:${req.id}`])).rows[0].n;
      expect(note).toBeGreaterThan(0);

      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.admit_gate_request($1, $2)", [IDS.compound, req.id])), /NOT_APPROVED/);
      const mine = await d<{ requests: { id: string }[] }>(step({ id: IDS.resident12 }, (q) => q("select public.my_invitations() d")));
      expect(mine.requests.map((r) => r.id)).toEqual([req.id]);
      await expectPgError(step({ id: IDS.resident27 }, (q) => q("select public.decide_gate_request($1, true)", [req.id])), /NOT_FOUND/);
      await step({ id: IDS.resident12 }, (q) => q("select public.decide_gate_request($1, true)", [req.id]));

      const list = await d<{ id: string; status: string }[]>(step({ id: IDS.guard }, (q) => q("select public.gate_requests($1) d", [IDS.compound])));
      expect(list.find((r) => r.id === req.id)?.status).toBe("active");
      const visit = await d<{ villa_number: string }>(step({ id: IDS.guard }, (q) => q("select public.admit_gate_request($1, $2) d", [IDS.compound, req.id])));
      expect(visit.villa_number).toBe("12");
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.admit_gate_request($1, $2)", [IDS.compound, req.id])), /PASS_USED/);
    });
  });

  it("declined requests cannot be admitted; unknown villas and empty villas are refused", async () => {
    await scenario(async (step) => {
      const req = await d<{ id: string }>(step({ id: IDS.guard }, (q) => q("select public.request_gate_approval($1, '27', 'Declined Walk-in') d", [IDS.compound])));
      await step({ id: IDS.resident27 }, (q) => q("select public.decide_gate_request($1, false)", [req.id]));
      await expectPgError(step({ id: IDS.resident27 }, (q) => q("select public.decide_gate_request($1, true)", [req.id])), /NOT_PENDING/);
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.admit_gate_request($1, $2)", [IDS.compound, req.id])), /PASS_DECLINED/);
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.request_gate_approval($1, '999', 'Nobody Test')", [IDS.compound])), /VILLA_NOT_FOUND/);
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.request_gate_approval($1, '60', 'Suspended Villa')", [IDS.compound])), /NO_RESIDENT/);
      await expectPgError(step({ id: IDS.resident12 }, (q) => q("select public.request_gate_approval($1, '12', 'Self Request')", [IDS.compound])), /FORBIDDEN/);
    });
  });
});
