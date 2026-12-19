"use server";
import {
  confirmLevel,
  createAssessment,
  dismissSuggestion,
  generateQuestions,
  saveAnswers,
  setControlOwnership,
  suggestLevel,
  type ConfirmInput,
  type CreateAssessmentInput,
} from "@murshid/core/assessment";
import { ingestSupportingDocument, type IngestResult } from "@murshid/core/knowledge";
import { runAction, uploadedFile, type ActionResult } from "@/lib/action";

const WIZARD = ["/assessments", "/assessments/[id]", "/assessments/[id]/controls/[caId]", "/maturity"];

export async function createAssessmentAction(input: CreateAssessmentInput): Promise<ActionResult<string>> {
  return runAction((ctx) => createAssessment(ctx, input), ["/assessments"]);
}

export async function generateQuestionsAction(controlAssessmentId: string): Promise<ActionResult<number>> {
  return runAction((ctx) => generateQuestions(ctx, controlAssessmentId), WIZARD);
}

export async function saveAnswersAction(
  controlAssessmentId: string,
  answers: Array<{ key: string; answer: string; note?: string | null }>,
): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await saveAnswers(ctx, controlAssessmentId, answers);
    return null;
  }, WIZARD);
}

export async function suggestLevelAction(controlAssessmentId: string): Promise<ActionResult<number>> {
  return runAction((ctx) => suggestLevel(ctx, controlAssessmentId), WIZARD);
}

export async function dismissSuggestionAction(controlAssessmentId: string): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await dismissSuggestion(ctx, controlAssessmentId);
    return null;
  }, WIZARD);
}

export async function confirmLevelAction(controlAssessmentId: string, input: ConfirmInput): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await confirmLevel(ctx, controlAssessmentId, input);
    return null;
  }, WIZARD);
}

export async function uploadSupportingAction(controlKey: string, form: FormData): Promise<ActionResult<IngestResult>> {
  return runAction(async (ctx) => {
    const file = await uploadedFile(form);
    const title = String(form.get("title") ?? "").trim();
    return ingestSupportingDocument(ctx, { ...file, controlKey, title: title || undefined });
  }, WIZARD);
}

export async function setOwnershipAction(
  controlId: string,
  input: { ownerId: string | null; targetLevel: number | null },
): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await setControlOwnership(ctx, controlId, input);
    return null;
  }, ["/maturity", "/maturity/controls/[controlId]"]);
}
