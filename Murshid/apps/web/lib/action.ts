import "server-only";
import { AppError, ARABIC_GENERIC, toErrorResponse, type RequestContext } from "@murshid/core";
import { enforceRequestLimit } from "@murshid/core/auth";
import { ForbiddenError, pickText, SodViolationError } from "@murshid/shared";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { actionContext } from "./context";
import { currentLocale } from "./i18n";

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; code: string; message: string };

/** Maps a thrown error to a result whose message is in the user's language where we have one. */
export async function actionError(error: unknown): Promise<ActionResult<never>> {
  const locale = await currentLocale();
  // Zod's issue messages are English only: the Arabic interface gets the generic sentence.
  if (error instanceof ZodError)
    return {
      ok: false,
      code: "validation_failed",
      message: locale === "ar" ? ARABIC_GENERIC.validation : error.issues.map((i) => i.message).join("; "),
    };
  if (error instanceof SodViolationError)
    return { ok: false, code: "sod_violation", message: pickText(error.localized, locale) || error.message };
  if (error instanceof ForbiddenError || error instanceof AppError) {
    const { body } = toErrorResponse(error);
    const localized = body.error.localized ? pickText(body.error.localized, locale) : "";
    return { ok: false, code: body.error.code, message: localized || body.error.message };
  }
  console.error(error);
  return { ok: false, code: "internal", message: locale === "ar" ? "حدث خطأ غير متوقع." : "Internal error" };
}

/**
 * Runs a server action body with the caller's context, revalidates the given paths on success
 * and turns errors into a result the client can show.
 */
export async function runAction<T>(
  fn: (ctx: RequestContext) => Promise<T>,
  revalidate: string[] = [],
): Promise<ActionResult<T>> {
  try {
    const ctx = await actionContext();
    await enforceRequestLimit(ctx);
    const data = await fn(ctx);
    for (const path of revalidate) revalidatePath(path, path.includes("[") ? "page" : undefined);
    return { ok: true, data };
  } catch (error) {
    return actionError(error);
  }
}

/** Reads an uploaded file from a server action's form data. */
export async function uploadedFile(form: FormData, name = "file"): Promise<{ fileName: string; mimeType: string; bytes: Uint8Array }> {
  const file = form.get(name);
  if (!(file instanceof File) || file.size === 0) throw new AppError("validation_failed", 422, "Choose a file to upload");
  return { fileName: file.name, mimeType: file.type || "application/octet-stream", bytes: new Uint8Array(await file.arrayBuffer()) };
}
