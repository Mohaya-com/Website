import type { Tx } from "@murshid/db";
import { assertSod, type SodCheck } from "@murshid/shared";
import { audit, type RequestContext } from "../context";

export interface SodEnforceInput extends Omit<SodCheck, "actorId"> {
  /** Defaults to the context's membership. */
  actorId?: string;
  entityType: string;
  entityId: string;
  overrideReason?: string | null;
}

/**
 * Enforces a segregation-of-duties rule inside the caller's transaction. Throws
 * SodViolationError when blocked; when an override is used it is written to the audit log
 * in the same transaction, so the action and its justification commit together.
 */
export async function enforceSod(
  tx: Tx,
  ctx: RequestContext,
  input: SodEnforceInput,
): Promise<{ overridden: boolean }> {
  const actorId = input.actorId ?? ctx.membershipId;
  if (!actorId) throw new Error("enforceSod: no acting membership in this context");
  const decision = assertSod(
    { rule: input.rule, actorId, conflictingIds: input.conflictingIds },
    { policy: ctx.settings.sod, subject: ctx.subject, overrideReason: input.overrideReason },
  );
  if (decision.overridden) {
    await audit(tx, ctx, {
      action: "sod.override",
      entityType: input.entityType,
      entityId: input.entityId,
      metadata: { rule: decision.rule },
      reason: decision.reason,
    });
  }
  return { overridden: decision.overridden };
}
