"use server";
import { proposeGapTasks, respondToItem, scoreInspection, startInspection } from "@murshid/core/inspection";
import { runAction } from "@/lib/action";
import { list, str, und } from "@/lib/form";

const PATHS = ["/inspections", "/inspections/[id]", "/approvals"];

export async function startInspectionAction(form: FormData) {
  return runAction(async (ctx) => {
    const id = await startInspection(ctx, { frameworkId: str(form, "frameworkId"), domainId: und(form, "domainId") ?? null });
    return { id, href: `/inspections/${id}` };
  }, PATHS);
}

export async function respondAction(itemId: string, form: FormData) {
  return runAction(async (ctx) => {
    await respondToItem(ctx, itemId, { response: str(form, "response"), evidenceIds: list(form, "evidenceIds") });
    return null;
  }, PATHS);
}

export async function scoreInspectionAction(id: string) {
  return runAction((ctx) => scoreInspection(ctx, id), PATHS);
}

export async function proposeGapsAction(id: string, form: FormData) {
  return runAction((ctx) => proposeGapTasks(ctx, id, { gapIds: list(form, "gapIds") }), PATHS);
}
