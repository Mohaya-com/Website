import { describe, expect, it } from "vitest";
import { CALCULATORS, KPI_CATALOGUE, kpiStatus, monthPeriod, parseMonth, type KpiChange, type KpiIncident, type KpiInputs } from "./kpi-calc";

const period = monthPeriod(2027, 3, "Asia/Riyadh");
const at = (iso: string) => new Date(`${iso}+03:00`);

function incident(p: Partial<KpiIncident>): KpiIncident {
  return { priority: 3, openedAt: at("2027-03-10T09:00:00"), respondedAt: null, resolvedAt: null, major: false, pirCompletedAt: null, problemId: null, status: "new", ...p };
}

function change(p: Partial<KpiChange>): KpiChange {
  return { type: "normal", status: "closed", submittedAt: at("2027-03-02T10:00:00"), actualStart: at("2027-03-05T22:00:00"), closedAt: at("2027-03-08T10:00:00"), outcome: "successful", hasRollbackPlan: true, pirCompletedAt: at("2027-03-08T10:00:00"), cabApproved: true, ...p };
}

describe("periods", () => {
  it("uses the tenant's month boundaries", () => {
    expect(period.start.toISOString()).toBe("2027-02-28T21:00:00.000Z");
    expect(period.end.toISOString()).toBe("2027-03-31T21:00:00.000Z");
    expect(monthPeriod(2027, 12, "Asia/Riyadh").end.toISOString()).toBe("2027-12-31T21:00:00.000Z");
    expect(parseMonth("2027-03")).toEqual({ year: 2027, month: 3 });
    expect(parseMonth("2027-13")).toBeNull();
  });
});

describe("incident KPIs", () => {
  const incidents = [
    incident({ priority: 1, respondedAt: at("2027-03-10T09:10:00"), resolvedAt: at("2027-03-10T13:00:00"), major: true, pirCompletedAt: at("2027-03-12T10:00:00"), problemId: "p1" }),
    incident({ priority: 2, respondedAt: at("2027-03-10T09:30:00"), resolvedAt: at("2027-03-11T09:00:00") }),
    incident({ priority: 3, respondedAt: at("2027-03-10T10:00:00") }),
    // Opened before the period: not counted for MTTA, counted for MTTR (resolved in March).
    incident({ priority: 3, openedAt: at("2027-02-27T09:00:00"), respondedAt: at("2027-02-27T09:20:00"), resolvedAt: at("2027-03-01T09:00:00") }),
  ];
  const inputs: KpiInputs = { period, incidents };

  it("means time to acknowledge over incidents opened in the period", () => {
    const r = CALCULATORS.inc_mtta(inputs);
    expect(r.value).toBe(33.3); // (10 + 30 + 60) / 3
    expect(r.denominator).toBe(3);
    expect(r.details).toEqual({ byPriority: { P1: 10, P2: 30, P3: 60 } });
  });

  it("means time to resolve over incidents resolved in the period", () => {
    const r = CALCULATORS.inc_mttr(inputs);
    expect(r.denominator).toBe(3);
    expect(r.value).toBe(round((4 + 24 + 48) / 3));
  });

  it("counts major incidents with a report and P1/P2 incidents linked to problems", () => {
    expect(CALCULATORS.inc_major_pir(inputs)).toMatchObject({ value: 100, numerator: 1, denominator: 1 });
    expect(CALCULATORS.prb_p12_linked(inputs)).toMatchObject({ value: 50, numerator: 1, denominator: 2 });
  });

  it("returns no value when there is nothing to measure", () => {
    expect(CALCULATORS.inc_major_pir({ period, incidents: [] })).toEqual({ value: null, numerator: 0, denominator: 0 });
  });
});

describe("SLA KPIs", () => {
  it("counts resolution clocks stopped in the period, per service, and ignores cancelled ones", () => {
    const stopped = at("2027-03-15T10:00:00");
    const r = CALCULATORS.sla_met({
      period,
      timers: [
        { recordType: "incident", kind: "resolution", stoppedAt: stopped, breached: false, serviceId: "a", serviceName: "Internet banking" },
        { recordType: "incident", kind: "resolution", stoppedAt: stopped, breached: true, serviceId: "a", serviceName: "Internet banking" },
        { recordType: "request", kind: "resolution", stoppedAt: stopped, breached: false, serviceId: null },
        { recordType: "incident", kind: "response", stoppedAt: stopped, breached: true, serviceId: "a" },
        { recordType: "incident", kind: "resolution", stoppedAt: stopped, breached: true, serviceId: "a", cancelled: true },
        { recordType: "incident", kind: "resolution", stoppedAt: null, breached: true, serviceId: "a" },
      ],
    });
    expect(r).toMatchObject({ value: 66.7, numerator: 2, denominator: 3, details: { byService: { "Internet banking": 50, "-": 100 } } });
    expect(CALCULATORS.inc_sla_met({ period, timers: [{ recordType: "incident", kind: "resolution", stoppedAt: stopped, breached: false, serviceId: null }] }).value).toBe(100);
  });
});

describe("problem KPIs", () => {
  it("averages the age of problems open at the period end", () => {
    const r = CALCULATORS.prb_open_age({
      period,
      problems: [
        { openedAt: new Date(period.end.getTime() - 10 * 86_400_000), status: "investigating", resolvedAt: null, closedAt: null },
        { openedAt: new Date(period.end.getTime() - 30 * 86_400_000), status: "known_error", resolvedAt: null, closedAt: null },
        { openedAt: at("2027-01-01T09:00:00"), status: "resolved", resolvedAt: at("2027-03-01T09:00:00"), closedAt: null },
      ],
    });
    expect(r).toMatchObject({ value: 20, denominator: 2 });
  });
});

describe("change KPIs", () => {
  const changes = [
    change({}),
    change({ type: "emergency", cabApproved: true, outcome: "rolled_back" }),
    change({ cabApproved: false, hasRollbackPlan: false }),
    change({ type: "standard", cabApproved: false, outcome: "successful_with_issues", hasRollbackPlan: false }),
  ];
  const inputs = { period, changes };

  it("measures CAB approval over normal and emergency changes only", () => {
    expect(CALCULATORS.chg_cab_approved(inputs)).toMatchObject({ value: 66.7, numerator: 2, denominator: 3 });
  });

  it("measures the emergency share and success rate", () => {
    expect(CALCULATORS.chg_emergency_share(inputs).value).toBe(25);
    expect(CALCULATORS.chg_success_rate(inputs)).toMatchObject({ value: 75, details: { byOutcome: { rolled_back: 1, successful: 2, successful_with_issues: 1 } } });
  });

  it("measures rollback plans and reviews", () => {
    expect(CALCULATORS.chg_rollback_plan(inputs)).toMatchObject({ numerator: 2, denominator: 3 });
    expect(CALCULATORS.chg_pir_done({ period, changes: [change({}), change({ status: "review", pirCompletedAt: null })] }).value).toBe(50);
  });
});

describe("patch KPIs", () => {
  it("counts patches due in the period that were applied by their target date", () => {
    const base = { releasedAt: at("2027-03-01T00:00:00"), targetDate: new Date("2027-03-15T00:00:00Z") };
    const r = CALCULATORS.pat_within_target({
      period,
      patches: [
        { ...base, severity: "critical", completedAt: at("2027-03-15T20:00:00"), status: "completed" },
        { ...base, severity: "critical", completedAt: at("2027-03-20T10:00:00"), status: "completed" },
        { ...base, severity: "high", completedAt: null, status: "in_progress" },
        { ...base, severity: "high", completedAt: null, status: "exception" },
      ],
    });
    expect(r).toMatchObject({ value: 33.3, numerator: 1, denominator: 3, details: { bySeverity: { critical: 50, high: 0 } } });
  });

  it("means days to patch", () => {
    const r = CALCULATORS.pat_mttp({
      period,
      patches: [{ severity: "low", releasedAt: at("2027-03-01T00:00:00"), targetDate: new Date("2027-05-30T00:00:00Z"), completedAt: at("2027-03-11T00:00:00"), status: "completed" }],
    });
    expect(r.value).toBe(10);
  });
});

describe("CMDB KPIs", () => {
  const recent = new Date(period.end.getTime() - 5 * 86_400_000);
  const old = new Date(period.end.getTime() - 60 * 86_400_000);
  const cis = [
    { ciClass: "server", criticality: "high", status: "active", ownerId: "m1", lastReconciledAt: recent, dependencies: 0 },
    { ciClass: "server", criticality: "high", status: "active", ownerId: null, lastReconciledAt: old, dependencies: 0 },
    { ciClass: "server", criticality: "low", status: "retired", ownerId: null, lastReconciledAt: null, dependencies: 0 },
    { ciClass: "business_service", criticality: "critical", status: "active", ownerId: "m2", lastReconciledAt: null, dependencies: 3 },
    { ciClass: "business_service", criticality: "critical", status: "active", ownerId: "m2", lastReconciledAt: null, dependencies: 0 },
  ];

  it("ignores retired CIs and measures ownership, reconciliation and service maps", () => {
    expect(CALCULATORS.cmdb_owner({ period, cis })).toMatchObject({ numerator: 3, denominator: 4 });
    expect(CALCULATORS.cmdb_reconciled({ period, cis, reconcileFreshDays: 30 })).toMatchObject({ value: 50, denominator: 2 });
    expect(CALCULATORS.cmdb_services_mapped({ period, cis })).toMatchObject({ value: 50 });
  });
});

describe("KPI status", () => {
  it("compares with target and warning in the KPI's direction", () => {
    const higher = { direction: "higher" as const, target: 95, warning: 90 };
    expect(kpiStatus(higher, 96)).toBe("met");
    expect(kpiStatus(higher, 92)).toBe("warning");
    expect(kpiStatus(higher, 80)).toBe("missed");
    const lower = { direction: "lower" as const, target: 30, warning: 60 };
    expect(kpiStatus(lower, 25)).toBe("met");
    expect(kpiStatus(lower, 45)).toBe("warning");
    expect(kpiStatus(lower, 90)).toBe("missed");
    expect(kpiStatus(higher, null)).toBe("no_data");
    expect(kpiStatus({ direction: "higher", target: null, warning: null }, 3)).toBe("no_target");
  });

  it("has a calculator for every catalogue entry", () => {
    for (const k of KPI_CATALOGUE) expect(typeof CALCULATORS[k.code]).toBe("function");
  });
});

function round(n: number) {
  return Math.round(n * 10) / 10;
}
