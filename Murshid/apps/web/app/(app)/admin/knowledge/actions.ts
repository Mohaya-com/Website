"use server";
import {
  confirmDocumentTags,
  createSource,
  deleteDocument,
  ingestDocument,
  setChunkTags,
  suggestTagsWithAi,
  updateSourceLicence,
  type IngestResult,
  type Licence,
  type SourceInput,
} from "@murshid/core/knowledge";
import { runAction, uploadedFile, type ActionResult } from "@/lib/action";

const PATHS = ["/admin/knowledge", "/admin/knowledge/[sourceId]", "/admin/knowledge/documents/[id]"];

export async function createSourceAction(input: SourceInput): Promise<ActionResult<string>> {
  return runAction((ctx) => createSource(ctx, input), PATHS);
}

export async function updateLicenceAction(sourceId: string, licence: Licence): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await updateSourceLicence(ctx, sourceId, licence);
    return null;
  }, PATHS);
}

export async function uploadDocumentAction(sourceId: string, form: FormData): Promise<ActionResult<IngestResult>> {
  return runAction(async (ctx) => {
    const file = await uploadedFile(form);
    const title = String(form.get("title") ?? "").trim();
    return ingestDocument(ctx, { ...file, sourceId, title: title || undefined });
  }, PATHS);
}

export async function deleteDocumentAction(documentId: string): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await deleteDocument(ctx, documentId);
    return null;
  }, PATHS);
}

export async function setChunkTagsAction(chunkId: string, controlKeys: string[]): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await setChunkTags(ctx, chunkId, controlKeys);
    return null;
  }, PATHS);
}

export async function confirmTagsAction(documentId: string): Promise<ActionResult<number>> {
  return runAction((ctx) => confirmDocumentTags(ctx, documentId), PATHS);
}

export async function suggestTagsAction(documentId: string): Promise<ActionResult<number>> {
  return runAction((ctx) => suggestTagsWithAi(ctx, documentId), PATHS);
}
