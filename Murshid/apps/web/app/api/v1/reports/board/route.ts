import { exportReport } from "@murshid/core/reporting";
import { apiRawRoute } from "@/lib/api";
import { attachment } from "@/lib/download";
import { exportFormat, exportLang } from "../params";

export const dynamic = "force-dynamic";

/** The board report: GET ?format=xlsx|pdf&lang=ar|en. Audited. */
export const GET = apiRawRoute(async (req, ctx) => {
  const file = await exportReport(ctx, {
    report: "board",
    format: exportFormat(req.nextUrl.searchParams),
    lang: exportLang(req.nextUrl.searchParams),
  });
  return attachment(file.bytes, file.fileName, file.mimeType);
});
