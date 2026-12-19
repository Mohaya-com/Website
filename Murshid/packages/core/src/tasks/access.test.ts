import { SYSTEM_ROLES, type Assignment, type ScopeType, type SystemRoleKey } from "@murshid/shared";
import { describe, expect, it } from "vitest";
import { canClaimTask, canMoveTask, canReadTask, type Actor, type TaskFacts } from "./access";

function role(key: SystemRoleKey, scopeType: ScopeType = "tenant", scopeId: string | null = null): Assignment {
  return { roleKey: key, permissions: SYSTEM_ROLES[key].permissions, scopeType, scopeId };
}

function actor(membershipId: string, assignments: Assignment[], groupIds: string[] = []): Actor {
  return { subject: { assignments }, membershipId, groupIds };
}

const task: TaskFacts = {
  frameworkId: "fw",
  domainId: "d1",
  groupId: "g1",
  ownerId: "owner",
  reviewerId: "rev",
  ownerDepartmentId: "dep",
  raciIds: ["acc"],
  mentionedIds: ["men"],
};

describe("task visibility", () => {
  it("lets scoped readers and involved people see a task", () => {
    expect(canReadTask(actor("x", [role("domain_owner", "domain", "d1")]), task)).toBe(true);
    expect(canReadTask(actor("x", [role("domain_owner", "domain", "d2")]), task)).toBe(false);
    expect(canReadTask(actor("rev", []), task)).toBe(true);
    expect(canReadTask(actor("acc", []), task)).toBe(true);
    expect(canReadTask(actor("men", []), task)).toBe(true);
    expect(canReadTask(actor("x", [], ["g1"]), task)).toBe(true);
    expect(canReadTask(actor("x", [], ["g2"]), task)).toBe(false);
  });
});

describe("who moves a task", () => {
  const executor = actor("owner", [role("task_executor")]);
  const other = actor("other", [role("task_executor")]);
  const reviewer = actor("rev", [role("reviewer")]);
  const pmo = actor("pmo", [role("pmo")]);

  it("lets the owner make executor moves on their own task only", () => {
    expect(canMoveTask(executor, task, "todo", "in_progress")).toBe(true);
    expect(canMoveTask(executor, task, "in_progress", "in_review")).toBe(true);
    expect(canMoveTask(other, task, "todo", "in_progress")).toBe(false);
    expect(canMoveTask(executor, task, "in_review", "done")).toBe(false);
    expect(canMoveTask(executor, task, "todo", "cancelled")).toBe(false);
  });

  it("lets the reviewer decide a task in review, and nothing else", () => {
    expect(canMoveTask(reviewer, task, "in_review", "done")).toBe(true);
    expect(canMoveTask(reviewer, task, "in_review", "in_progress")).toBe(true);
    expect(canMoveTask(reviewer, task, "in_review", "cancelled")).toBe(false);
    expect(canMoveTask(reviewer, task, "todo", "in_progress")).toBe(false);
  });

  it("lets managers make any move", () => {
    expect(canMoveTask(pmo, task, "backlog", "todo")).toBe(true);
    expect(canMoveTask(pmo, task, "done", "in_progress")).toBe(true);
  });
});

describe("claiming group tasks", () => {
  const unowned = { ...task, ownerId: null };
  it("lets a group member with task:execute take an unowned group task", () => {
    expect(canClaimTask(actor("m", [role("task_executor")], ["g1"]), unowned)).toBe(true);
    expect(canClaimTask(actor("m", [role("task_executor")], ["g2"]), unowned)).toBe(false);
    expect(canClaimTask(actor("m", [role("reviewer")], ["g1"]), unowned)).toBe(false);
    expect(canClaimTask(actor("m", [role("task_executor")], ["g1"]), task)).toBe(false);
    // The reviewer may not become the owner.
    expect(canClaimTask(actor("rev", [role("task_executor")], ["g1"]), unowned)).toBe(false);
  });
});
