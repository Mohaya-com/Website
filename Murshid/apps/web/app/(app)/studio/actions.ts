"use server";
import {
  createDocument,
  publishDocument,
  reviseDocument,
  saveDocumentVersion,
  submitDocument,
  tailorDocument,
  type VersionInputs,
} from "@murshid/core/templates";
import { runAction } from "@/lib/action";
import { str } from "@/lib/form";

const PATHS = ["/studio", "/studio/documents/[id]", "/approvals"];

export async function createDocumentAction(templateId: string, form: FormData) {
  return runAction(async (ctx) => {
    const ar = str(form, "titleAr");
    const en = str(form, "titleEn");
    const id = await createDocument(ctx, { templateId, title: ar || en ? { ar, en } : undefined });
    return { id, href: `/studio/documents/${id}` };
  }, PATHS);
}

/**
 * Reads the editor: placeholder values as `ph:<name>:ar|en`, tailoring paragraphs as
 * `note:<sectionKey>:ar|en`, and the change note.
 */
function readInputs(form: FormData): VersionInputs & { changeNote: string } {
  const placeholders: VersionInputs["placeholders"] = {};
  const notes = new Map<string, { ar: string; en: string }>();
  for (const [key, raw] of form.entries()) {
    if (typeof raw !== "string") continue;
    const [kind, name, lang] = key.split(":");
    if ((lang !== "ar" && lang !== "en") || !name) continue;
    if (kind === "ph") (placeholders[name] ??= { ar: "", en: "" })[lang] = raw.trim();
    if (kind === "note") {
      const n = notes.get(name) ?? { ar: "", en: "" };
      n[lang] = raw.trim();
      notes.set(name, n);
    }
  }
  return {
    placeholders,
    notes: [...notes.entries()].filter(([, text]) => text.ar || text.en).map(([sectionKey, text]) => ({ sectionKey, text })),
    changeNote: str(form, "changeNote"),
  };
}

export async function saveDocumentAction(id: string, form: FormData) {
  return runAction((ctx) => saveDocumentVersion(ctx, id, readInputs(form)), PATHS);
}

export async function tailorDocumentAction(id: string) {
  return runAction((ctx) => tailorDocument(ctx, id), PATHS);
}

export async function submitDocumentAction(id: string) {
  return runAction((ctx) => submitDocument(ctx, id), PATHS);
}

export async function publishDocumentAction(id: string) {
  return runAction(async (ctx) => {
    await publishDocument(ctx, id);
    return null;
  }, PATHS);
}

export async function reviseDocumentAction(id: string) {
  return runAction((ctx) => reviseDocument(ctx, id), PATHS);
}
