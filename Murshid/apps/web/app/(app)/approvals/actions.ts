"use server";
import { AppError } from "@murshid/core";
import type { DecisionInput, DecisionOutcome } from "@murshid/core/approvals";
import { decideServiceRequest } from "@murshid/core/itsm";
import { decideRoadmap } from "@murshid/core/planning";
import { runAction, type ActionResult } from "@/lib/action";

/** Dispatches a decision to the subject's module, which applies the outcome in the same transaction. */
export async function decideAction(
  requestId: string,
  subjectType: string,
  input: DecisionInput,
): Promise<ActionResult<DecisionOutcome>> {
  return runAction(
    async (ctx) => {
      switch (subjectType) {
        case "roadmap":
          return decideRoadmap(ctx, requestId, input);
        case "service_request":
          return decideServiceRequest(ctx, requestId, input);
        default:
          throw new AppError("unsupported_subject", 422, `No approval handler for ${subjectType}`);
      }
    },
    ["/approvals", "/roadmaps", "/roadmaps/[id]", "/itsm/requests", "/itsm/requests/[id]"],
  );
}
