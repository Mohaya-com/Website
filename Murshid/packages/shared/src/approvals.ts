import { z } from "zod";
import { LocalizedTextSchema } from "./locale";
import { isPermission, SYSTEM_ROLE_KEYS, type Permission } from "./permissions";
import { can, type Subject } from "./rbac";

/**
 * Generic approval flows (PLAN 2.7): ordered steps, each approved by any one eligible person or
 * by all of them. Pure logic; the core approvals module stores requests and decisions.
 */

export const ApprovalStepSchema = z.object({
  key: z.string().min(1).max(40),
  name: LocalizedTextSchema,
  /** Holders of any of these roles may approve; empty means anyone holding `permission`. */
  roleKeys: z.array(z.enum(SYSTEM_ROLE_KEYS)).default([]),
  permission: z.string().refine(isPermission, "Unknown permission").nullable().default(null),
  /** "any": one approval completes the step. "all": `required` distinct approvals do. */
  mode: z.enum(["any", "all"]).default("any"),
  required: z.number().int().min(1).max(10).default(1),
});
export type ApprovalStep = z.infer<typeof ApprovalStepSchema>;

export const ApprovalStepsSchema = z.array(ApprovalStepSchema).min(1).max(8);

export function parseSteps(value: unknown): ApprovalStep[] {
  return ApprovalStepsSchema.parse(value);
}

/** Whether a person may decide on a step: right role and, when set, the step's permission. */
export function eligibleForStep(step: ApprovalStep, subject: Subject): boolean {
  if (step.permission && !can(subject, step.permission as Permission)) return false;
  if (!step.roleKeys.length) return !!step.permission;
  return subject.assignments.some((a) => (step.roleKeys as string[]).includes(a.roleKey));
}

export interface DecisionRecord {
  stepIndex: number;
  approverId: string;
  verdict: "approve" | "reject";
}

export interface ApprovalState {
  status: "pending" | "approved" | "rejected";
  currentStep: number;
}

/** Approvals needed to complete a step. */
export function approvalsNeeded(step: ApprovalStep): number {
  return step.mode === "all" ? step.required : 1;
}

/**
 * The request's state after its decisions. A rejection at any step rejects the request; a step
 * completes when it has enough distinct approvals, and the request is approved after the last.
 */
export function approvalState(steps: readonly ApprovalStep[], decisions: readonly DecisionRecord[]): ApprovalState {
  for (let i = 0; i < steps.length; i++) {
    const atStep = decisions.filter((d) => d.stepIndex === i);
    if (atStep.some((d) => d.verdict === "reject")) return { status: "rejected", currentStep: i };
    const approvers = new Set(atStep.filter((d) => d.verdict === "approve").map((d) => d.approverId));
    if (approvers.size < approvalsNeeded(steps[i]!)) return { status: "pending", currentStep: i };
  }
  return { status: "approved", currentStep: steps.length - 1 };
}
