"use server";
import { AppError } from "@murshid/core";
import {
  createEvidence,
  reviewEvidence,
  runCoach,
  submitEvidence,
  updateEvidenceDraft,
  type EvidenceCreateInput,
  type ReviewInput,
  type ReviewResult,
} from "@murshid/core/evidence";
import { runAction, type ActionResult } from "@/lib/action";

const PATHS = ["/evidence", "/evidence/[id]", "/tasks", "/tasks/[id]", "/my-work", "/maturity", "/dashboard"];

const text = (form: FormData, name: string): string | undefined => {
  const value = form.get(name);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
};

/** Uploads evidence from the upload form; returns the new record's id. */
export async function uploadEvidenceAction(form: FormData): Promise<ActionResult<string>> {
  return runAction(async (ctx) => {
    const kind = (text(form, "kind") ?? "file") as "file" | "link" | "system_record";
    const input: EvidenceCreateInput = {
      taskId: text(form, "taskId"),
      requiredKey: text(form, "requiredKey"),
      previousId: text(form, "previousId"),
      controlId: text(form, "controlId"),
      title: text(form, "title") ?? "",
      description: text(form, "description"),
      kind,
      externalUrl: kind === "link" ? text(form, "url") : undefined,
      externalRef: kind === "system_record" ? text(form, "reference") : undefined,
      periodStart: text(form, "periodStart"),
      periodEnd: text(form, "periodEnd"),
      validUntil: text(form, "validUntil"),
    };
    let file: { bytes: Uint8Array; fileName: string } | undefined;
    if (kind === "file") {
      const value = form.get("file");
      if (!(value instanceof File) || value.size === 0) throw new AppError("validation_failed", 422, "Choose a file to upload");
      file = { fileName: value.name, bytes: new Uint8Array(await value.arrayBuffer()) };
    }
    return createEvidence(ctx, input, file);
  }, PATHS);
}

export async function submitEvidenceAction(id: string): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await submitEvidence(ctx, id);
    return null;
  }, PATHS);
}

export async function reviewEvidenceAction(id: string, input: ReviewInput): Promise<ActionResult<ReviewResult>> {
  return runAction((ctx) => reviewEvidence(ctx, id, input), PATHS);
}

export async function runCoachAction(id: string): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await runCoach(ctx, id);
    return null;
  }, ["/evidence/[id]"]);
}

export async function updateDraftAction(
  id: string,
  input: { title: string; description: string | null; periodStart: string | null; periodEnd: string | null; validUntil: string | null },
): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await updateEvidenceDraft(ctx, id, input);
    return null;
  }, ["/evidence/[id]"]);
}
