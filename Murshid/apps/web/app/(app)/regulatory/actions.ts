"use server";
import { analyseUpdate, decideImpact, registerUpdate, submitUpdate } from "@murshid/core/regulatory";
import { runAction } from "@/lib/action";
import { opt, str } from "@/lib/form";

const PATHS = ["/regulatory", "/regulatory/[id]", "/approvals"];

export async function registerUpdateAction(form: FormData) {
  return runAction(async (ctx) => {
    const status = str(form, "textStatus");
    const id = await registerUpdate(ctx, {
      issuer: str(form, "issuer"),
      referenceNumber: opt(form, "referenceNumber"),
      title: { ar: str(form, "titleAr"), en: str(form, "titleEn") },
      summary: { ar: str(form, "summaryAr"), en: str(form, "summaryEn") },
      issuedOn: str(form, "issuedOn"),
      effectiveOn: opt(form, "effectiveOn"),
      frameworkId: opt(form, "frameworkId"),
      textStatus: status === "official" || status === "pending" ? status : "working",
    });
    return { id, href: `/regulatory/${id}` };
  }, PATHS);
}

export async function analyseUpdateAction(id: string) {
  return runAction((ctx) => analyseUpdate(ctx, id), PATHS);
}

export async function decideImpactAction(impactId: string, decision: "accepted" | "rejected" | "proposed") {
  return runAction(async (ctx) => {
    await decideImpact(ctx, impactId, { decision });
    return null;
  }, PATHS);
}

export async function submitUpdateAction(id: string) {
  return runAction((ctx) => submitUpdate(ctx, id), PATHS);
}
