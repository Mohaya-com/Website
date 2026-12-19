import type { LocalizedText } from "./locale";
import { can, type Subject } from "./rbac";

/**
 * Segregation-of-duties rules (docs/ARCHITECTURE.md §6). Each check compares the actor against
 * the people who already hold a conflicting duty on the same record. Services call
 * `evaluateSod` before writing; the core wrapper audits every override.
 *
 * - overridable: a holder of `sod:override` may proceed with a written reason.
 * - relaxable:   a Tenant Admin may switch the rule off for the tenant.
 */
export const SOD_RULES = {
  task_owner_reviewer: {
    overridable: false,
    relaxable: false,
    message: {
      ar: "لا يمكن لمالك المهمة أن يكون مراجعها.",
      en: "The task owner cannot review the same task.",
    },
  },
  control_owner_evidence_review: {
    overridable: true,
    relaxable: false,
    message: {
      ar: "لا يمكن لمالك الضابط مراجعة أدلة الضابط نفسه.",
      en: "A control's owner cannot review evidence for that control.",
    },
  },
  evidence_submitter_approver: {
    overridable: false,
    relaxable: false,
    message: { ar: "لا يمكن لمقدّم الدليل اعتماده.", en: "Whoever submitted the evidence cannot approve it." },
  },
  change_requester_approver: {
    overridable: false,
    relaxable: false,
    message: { ar: "لا يمكن لطالب التغيير اعتماده.", en: "The change requester cannot approve the change." },
  },
  change_implementer_pir: {
    overridable: true,
    relaxable: false,
    message: {
      ar: "لا يمكن لمنفّذ التغيير إجراء مراجعة ما بعد التنفيذ.",
      en: "The change implementer cannot perform the post-implementation review.",
    },
  },
  assessor_control_owner: {
    overridable: true,
    relaxable: true,
    message: {
      ar: "لا يمكن للمقيّم تأكيد مستوى نضج ضابط يملكه.",
      en: "An assessor cannot confirm the maturity level of a control they own.",
    },
  },
  approval_requester_approver: {
    overridable: false,
    relaxable: false,
    message: {
      ar: "لا يمكن لمقدّم طلب الاعتماد أن يعتمده.",
      en: "Whoever requested an approval cannot approve it.",
    },
  },
  approval_repeat_approver: {
    overridable: true,
    relaxable: true,
    message: {
      ar: "لا يمكن للشخص نفسه اعتماد أكثر من مرحلة في الطلب نفسه.",
      en: "The same person cannot approve more than one step of a request.",
    },
  },
} as const satisfies Record<string, { overridable: boolean; relaxable: boolean; message: LocalizedText }>;

export type SodRuleId = keyof typeof SOD_RULES;
export const SOD_RULE_IDS = Object.keys(SOD_RULES) as SodRuleId[];
export const RELAXABLE_SOD_RULES = SOD_RULE_IDS.filter((id) => SOD_RULES[id].relaxable);

export const SOD_OVERRIDE_MIN_REASON = 10;

export interface SodCheck {
  rule: SodRuleId;
  /** Membership id of the person about to act. */
  actorId: string;
  /** Membership ids that hold the conflicting duty on this record (missing values are ignored). */
  conflictingIds: ReadonlyArray<string | null | undefined>;
}

export interface SodPolicy {
  /** Relaxable rules switched off for the tenant. */
  relaxed: readonly SodRuleId[];
}

export type SodDecision =
  | { allowed: true; overridden: false; rule: SodRuleId }
  | { allowed: true; overridden: true; rule: SodRuleId; reason: string }
  | {
      allowed: false;
      rule: SodRuleId;
      code: "conflict" | "override_not_allowed" | "override_forbidden" | "reason_required";
    };

export interface SodEvaluateOptions {
  policy?: SodPolicy;
  subject?: Subject;
  /** A written reason asks to override the rule. */
  overrideReason?: string | null;
}

export function evaluateSod(check: SodCheck, options: SodEvaluateOptions = {}): SodDecision {
  const { rule } = check;
  const definition = SOD_RULES[rule];
  const relaxed = definition.relaxable && (options.policy?.relaxed ?? []).includes(rule);
  const conflict = check.conflictingIds.some((id) => id != null && id === check.actorId);
  if (!conflict || relaxed) return { allowed: true, overridden: false, rule };

  const reason = options.overrideReason?.trim();
  if (reason === undefined || reason === "") return { allowed: false, rule, code: "conflict" };
  if (!definition.overridable) return { allowed: false, rule, code: "override_not_allowed" };
  if (!options.subject || !can(options.subject, "sod:override"))
    return { allowed: false, rule, code: "override_forbidden" };
  if (reason.length < SOD_OVERRIDE_MIN_REASON) return { allowed: false, rule, code: "reason_required" };
  return { allowed: true, overridden: true, rule, reason };
}

export class SodViolationError extends Error {
  readonly rule: SodRuleId;
  readonly code: Extract<SodDecision, { allowed: false }>["code"];
  readonly localized: LocalizedText;
  constructor(decision: Extract<SodDecision, { allowed: false }>) {
    super(`Segregation of duties: ${SOD_RULES[decision.rule].message.en} (${decision.code})`);
    this.name = "SodViolationError";
    this.rule = decision.rule;
    this.code = decision.code;
    this.localized = SOD_RULES[decision.rule].message;
  }
}

/** Throws SodViolationError when the check fails; returns the decision otherwise. */
export function assertSod(
  check: SodCheck,
  options: SodEvaluateOptions = {},
): Extract<SodDecision, { allowed: true }> {
  const decision = evaluateSod(check, options);
  if (!decision.allowed) throw new SodViolationError(decision);
  return decision;
}
