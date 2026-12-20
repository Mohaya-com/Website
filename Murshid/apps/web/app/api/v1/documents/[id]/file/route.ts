import { ValidationError } from "@murshid/core";
import { documentFile } from "@murshid/core/templates";
import { apiRawRoute } from "@/lib/api";
import { attachment } from "@/lib/download";

export const dynamic = "force-dynamic";

/**
 * A generated document as DOCX or PDF: GET ?format=docx|pdf&lang=ar|en[&version=N]. Without a
 * version, the approved text in force (or the draft when nothing is approved yet). Audited.
 */
export const GET = apiRawRoute<{ id: string }>(async (req, ctx, { id }) => {
  const p = req.nextUrl.searchParams;
  const format = p.get("format") ?? "docx";
  if (format !== "docx" && format !== "pdf") throw new ValidationError("Use format docx or pdf", { field: "format" });
  const v = p.get("version");
  const version = v ? Number(v) : undefined;
  if (version !== undefined && !(Number.isInteger(version) && version > 0)) throw new ValidationError("Use a version number", { field: "version" });
  const file = await documentFile(ctx, id, { format, lang: p.get("lang") === "en" ? "en" : "ar", version });
  return attachment(file.bytes, file.fileName, file.mimeType);
});
