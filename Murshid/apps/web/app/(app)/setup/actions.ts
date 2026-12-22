"use server";
import {
  assignGaps,
  chooseFrameworks,
  classifyUpload,
  completeSetup,
  createTeam,
  reachStep,
  recordManualEntry,
  removeExemption,
  saveResponsibilities,
  uploadDocument,
  type ManualEntryInput,
  type UploadSuggestion,
} from "@murshid/core/onboarding";
import { SETUP_STEPS, type SetupStep } from "@murshid/shared";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { runAction, uploadedFile, type ActionResult } from "@/lib/action";
import { actionContext } from "@/lib/context";
import { SETUP_LATER_COOKIE } from "@/lib/setup";

const refresh = () => revalidatePath("/setup", "layout");

const text = (form: FormData, name: string): string | undefined => {
  const value = form.get(name);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
};

/** `versions` names a version per code; a code left out follows the newest version. */
export async function chooseFrameworksAction(codes: string[], versions: Record<string, string> = {}): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await chooseFrameworks(ctx, { codes, versions });
    refresh();
    return null;
  });
}

export async function saveTeamsAction(
  rows: Array<{ frameworkCode: string; domainCode: string; groupId: string | null; ownerId: string | null }>,
): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await saveResponsibilities(ctx, { rows });
    refresh();
    return null;
  });
}

export async function createTeamAction(input: {
  nameAr: string;
  nameEn: string;
  memberIds: string[];
  leadId: string | null;
}): Promise<ActionResult<string>> {
  return runAction(async (ctx) =>
    createTeam(ctx, { name: { ar: input.nameAr, en: input.nameEn }, memberIds: input.memberIds, leadId: input.leadId }),
  );
}

/** Suggests the control and type of one file of a bulk upload (nothing is stored). */
export async function classifyAction(form: FormData): Promise<ActionResult<UploadSuggestion>> {
  return runAction(async (ctx) => {
    const file = await uploadedFile(form);
    return classifyUpload(ctx, { bytes: file.bytes, fileName: file.fileName });
  });
}

/** Stores one document as evidence for a control and hands it to review. */
export async function uploadDocumentAction(form: FormData): Promise<ActionResult<string>> {
  return runAction(async (ctx) => {
    const file = await uploadedFile(form);
    const id = await uploadDocument(
      ctx,
      { controlId: text(form, "controlId") ?? "", documentType: text(form, "documentType") ?? "", title: text(form, "title") },
      { bytes: file.bytes, fileName: file.fileName },
    );
    refresh();
    return id;
  });
}

export async function manualEntryAction(input: ManualEntryInput): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await recordManualEntry(ctx, input);
    refresh();
    return null;
  });
}

export async function removeExemptionAction(controlId: string, documentType: string): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await removeExemption(ctx, { controlId, documentType });
    refresh();
    return null;
  });
}

export async function assignGapsAction(
  tasks: Array<{ controlId: string; documentTypes: string[]; groupId: string | null; ownerId: string | null; dueDate: string | null }>,
): Promise<ActionResult<number>> {
  return runAction(async (ctx) => {
    const ids = await assignGaps(ctx, { tasks });
    refresh();
    revalidatePath("/tasks");
    return ids.length;
  });
}

export async function reachStepAction(step: string): Promise<ActionResult> {
  return runAction(async (ctx) => {
    if (!(SETUP_STEPS as readonly string[]).includes(step)) return null;
    await reachStep(ctx, step as SetupStep);
    refresh();
    return null;
  });
}

export async function completeSetupAction(): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await completeSetup(ctx);
    revalidatePath("/dashboard");
    return null;
  });
}

/** "Continue later": the dashboard stops sending this admin to the wizard until they sign in again. */
export async function setupLaterAction(): Promise<void> {
  const ctx = await actionContext();
  (await cookies()).set(SETUP_LATER_COOKIE, ctx.tenantId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.APP_URL?.startsWith("https://") ?? false,
    path: "/",
  });
  redirect("/dashboard");
}
