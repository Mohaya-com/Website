import { NotFoundError } from "@murshid/core";
import { packageFile } from "@murshid/core/itsm";
import { apiRawRoute } from "@/lib/api";
import { attachment } from "@/lib/download";

export const dynamic = "force-dynamic";

const KINDS = ["xlsx", "pdf", "manifest"] as const;

/** Downloads a file of an ITSM evidence package: the workbook, the PDF summary or the manifest. */
export const GET = apiRawRoute<{ id: string; kind: string }>(async (_req, ctx, { id, kind }) => {
  if (!/^[0-9a-f-]{36}$/i.test(id) || !KINDS.includes(kind as (typeof KINDS)[number])) throw new NotFoundError("Package");
  const file = await packageFile(ctx, id, kind as (typeof KINDS)[number]);
  return attachment(file.bytes, file.fileName, file.mimeType, file.sha256);
});
