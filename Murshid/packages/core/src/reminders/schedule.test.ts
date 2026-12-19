import { describe, expect, it } from "vitest";
import {
  DEFAULT_ESCALATION_STEPS,
  dueEscalationSteps,
  EscalationStepsSchema,
  planReminders,
  workdayOnOrBefore,
  type Calendar,
} from "./schedule";

// Riyadh, Sunday–Thursday, 08:00. 2027-03-14 is a Sunday; 2027-03-19/20 are Friday/Saturday.
const riyadh: Calendar = { timeZone: "Asia/Riyadh", workweek: [0, 1, 2, 3, 4], notifyHour: 8 };
const at = (iso: string) => new Date(iso);

describe("reminder plan", () => {
  it("schedules 7, 3 and 1 days before and on the due day, at 08:00 Riyadh time", () => {
    const plan = planReminders("2027-03-25", [7, 3, 1, 0], riyadh, at("2027-03-01T00:00:00Z"));
    expect(plan.map((p) => [p.offsetDays, p.scheduledFor.toISOString()])).toEqual([
      [7, "2027-03-18T05:00:00.000Z"],
      [3, "2027-03-22T05:00:00.000Z"],
      [1, "2027-03-24T05:00:00.000Z"],
      [0, "2027-03-25T05:00:00.000Z"],
    ]);
  });

  it("moves a reminder off the weekend to the working day before", () => {
    // Due Sunday 2027-03-21: one day before is Saturday, so it goes out on Thursday 18th.
    expect(workdayOnOrBefore("2027-03-20", riyadh.workweek)).toBe("2027-03-18");
    const plan = planReminders("2027-03-21", [1, 0], riyadh, at("2027-03-01T00:00:00Z"));
    expect(plan.map((p) => [p.offsetDays, p.scheduledFor.toISOString().slice(0, 10)])).toEqual([
      [1, "2027-03-18"],
      [0, "2027-03-21"],
    ]);
  });

  it("merges offsets that land on the same day, keeping the nearer one", () => {
    // Due Sunday 21st: 3 days before is Thursday 18th; 2 days before (Friday) also moves to the 18th.
    const plan = planReminders("2027-03-21", [3, 2], riyadh, at("2027-03-01T00:00:00Z"));
    expect(plan).toHaveLength(1);
    expect(plan[0]!.offsetDays).toBe(2);
  });

  it("drops reminders already in the past (a task created close to its due date)", () => {
    const plan = planReminders("2027-03-25", [7, 3, 1, 0], riyadh, at("2027-03-23T06:00:00Z"));
    expect(plan.map((p) => p.offsetDays)).toEqual([1, 0]);
  });

  it("reschedules from scratch when the due date moves", () => {
    const before = planReminders("2027-03-25", [1], riyadh, at("2027-03-01T00:00:00Z"));
    const after = planReminders("2027-04-08", [1], riyadh, at("2027-03-01T00:00:00Z"));
    expect(before[0]!.scheduledFor.toISOString().slice(0, 10)).toBe("2027-03-24");
    expect(after[0]!.scheduledFor.toISOString().slice(0, 10)).toBe("2027-04-07");
  });
});

describe("escalation steps", () => {
  const due = "2027-03-15"; // Monday

  it("does nothing on or before the due date", () => {
    expect(dueEscalationSteps(due, DEFAULT_ESCALATION_STEPS, riyadh, at("2027-03-15T20:00:00Z"))).toEqual([]);
  });

  it("fires the first step at 08:00 on the first day overdue", () => {
    expect(dueEscalationSteps(due, DEFAULT_ESCALATION_STEPS, riyadh, at("2027-03-16T04:59:00Z"))).toEqual([]);
    expect(dueEscalationSteps(due, DEFAULT_ESCALATION_STEPS, riyadh, at("2027-03-16T05:00:00Z"))).toEqual([0]);
  });

  it("selects every step reached, so a late sweep catches up", () => {
    expect(dueEscalationSteps(due, DEFAULT_ESCALATION_STEPS, riyadh, at("2027-03-18T06:00:00Z"))).toEqual([0, 1]);
    expect(dueEscalationSteps(due, DEFAULT_ESCALATION_STEPS, riyadh, at("2027-03-23T06:00:00Z"))).toEqual([0, 1, 2]);
  });

  it("waits over the weekend and fires on the next working day", () => {
    // Due Wednesday 17th; +3 days is Saturday 20th: nothing then, both steps on Sunday 21st.
    expect(dueEscalationSteps("2027-03-17", DEFAULT_ESCALATION_STEPS, riyadh, at("2027-03-20T06:00:00Z"))).toEqual([]);
    expect(dueEscalationSteps("2027-03-17", DEFAULT_ESCALATION_STEPS, riyadh, at("2027-03-21T06:00:00Z"))).toEqual([0, 1]);
  });

  it("validates rules: increasing days and known recipients", () => {
    expect(EscalationStepsSchema.safeParse(DEFAULT_ESCALATION_STEPS).success).toBe(true);
    expect(
      EscalationStepsSchema.safeParse([
        { daysOverdue: 3, recipients: ["owner"] },
        { daysOverdue: 1, recipients: ["manager"] },
      ]).success,
    ).toBe(false);
    expect(EscalationStepsSchema.safeParse([{ daysOverdue: 1, recipients: ["ceo"] }]).success).toBe(false);
    expect(EscalationStepsSchema.safeParse([{ daysOverdue: 1, recipients: ["role:pmo"] }]).success).toBe(true);
  });
});
