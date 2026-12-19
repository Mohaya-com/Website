import { describe, expect, it } from "vitest";
import { channelsFor, notificationText } from "./notifications";
import {
  canMoveEvidence,
  missingEvidence,
  nextStatuses,
  parseRequiredEvidence,
  transitionActor,
  transitionRule,
  type RequiredEvidence,
} from "./tasks";

describe("task state machine", () => {
  it("allows only listed transitions", () => {
    expect(transitionRule("todo", "done")).toBeNull();
    expect(transitionRule("backlog", "in_review")).toBeNull();
    expect(transitionRule("done", "cancelled")).toBeNull();
    expect(transitionRule("todo", "in_progress")).not.toBeNull();
  });

  it("closes a task only from review, by someone other than the owner, with approved evidence", () => {
    expect(nextStatuses("in_progress")).not.toContain("done");
    expect(transitionRule("in_review", "done")).toEqual({ dependenciesDone: true, evidenceApproved: true, notOwner: true });
  });

  it("needs a reason to block, cancel, reopen or send back", () => {
    for (const [from, to] of [
      ["todo", "blocked"],
      ["in_progress", "cancelled"],
      ["done", "in_progress"],
      ["in_review", "in_progress"],
    ] as const) {
      expect(transitionRule(from, to)?.reason).toBe(true);
    }
  });

  it("separates the executor's own moves from managers' decisions", () => {
    expect(transitionActor("todo", "in_progress")).toBe("executor");
    expect(transitionActor("in_progress", "in_review")).toBe("executor");
    expect(transitionActor("in_review", "done")).toBe("manager");
    expect(transitionActor("backlog", "todo")).toBe("manager");
    expect(transitionActor("done", "in_progress")).toBe("manager");
  });
});

describe("task closure gate", () => {
  const required: RequiredEvidence[] = [
    { key: "policy", title: { ar: "سياسة", en: "Policy" }, criterionIds: [] },
    { key: "report", title: { ar: "تقرير", en: "Report" }, criterionIds: [] },
  ];
  const now = new Date("2027-03-10T10:00:00Z");

  it("lists items without approved evidence", () => {
    const missing = missingEvidence(
      required,
      [
        { requiredKey: "policy", status: "approved", validUntil: null },
        { requiredKey: "report", status: "submitted", validUntil: null },
      ],
      now,
    );
    expect(missing.map((m) => m.key)).toEqual(["report"]);
  });

  it("does not count expired or rejected evidence, nor evidence linked to another item", () => {
    const missing = missingEvidence(
      required,
      [
        { requiredKey: "policy", status: "approved", validUntil: new Date("2027-03-09") },
        { requiredKey: "report", status: "rejected", validUntil: null },
        { requiredKey: null, status: "approved", validUntil: null },
      ],
      now,
    );
    expect(missing).toHaveLength(2);
  });

  it("counts evidence valid until today", () => {
    expect(
      missingEvidence(required.slice(0, 1), [{ requiredKey: "policy", status: "approved", validUntil: new Date("2027-03-10") }], now),
    ).toHaveLength(0);
  });

  it("ignores malformed required-evidence JSON", () => {
    expect(parseRequiredEvidence([{ key: "" }])).toEqual([]);
    expect(parseRequiredEvidence(null)).toEqual([]);
  });
});

describe("evidence state machine", () => {
  it("is decided once; a rejection is final and an approval can only expire", () => {
    expect(canMoveEvidence("draft", "submitted")).toBe(true);
    expect(canMoveEvidence("submitted", "approved")).toBe(true);
    expect(canMoveEvidence("rejected", "submitted")).toBe(false);
    expect(canMoveEvidence("approved", "rejected")).toBe(false);
    expect(canMoveEvidence("approved", "expired")).toBe(true);
    expect(canMoveEvidence("draft", "approved")).toBe(false);
  });
});

describe("notifications", () => {
  it("uses the person's channels, or the defaults", () => {
    expect(channelsFor("task.escalated", null)).toEqual(["email", "teams"]);
    expect(channelsFor("task.escalated", { "task.escalated": [] })).toEqual([]);
    expect(channelsFor("task.assigned", { "task.assigned": ["teams", "sms"] })).toEqual(["teams"]);
  });

  it("renders in both languages with Arabic plurals", () => {
    const p = { link: "/tasks/x", taskNumber: 42, taskTitle: { ar: "تحديث السياسة", en: "Update the policy" } };
    expect(notificationText("task.reminder", { ...p, daysLeft: 3 }, "ar").title).toBe("T-0042 تحديث السياسة تستحق بعد 3 أيام");
    expect(notificationText("task.reminder", { ...p, daysLeft: 1 }, "en").title).toBe("T-0042 Update the policy is due in 1 day");
    expect(notificationText("task.reminder", { ...p, daysLeft: 0 }, "en").title).toBe("T-0042 Update the policy is due today");
    expect(notificationText("task.escalated", { ...p, daysOverdue: 2 }, "ar").title).toContain("متأخرة يومان");
  });
});
