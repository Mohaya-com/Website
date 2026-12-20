import { ValidationError } from "@murshid/core";
import { exportReport } from "@murshid/core/reporting";
import { apiRawRoute } from "@/lib/api";
import { attachment } from "@/lib/download";
import { exportFormat, exportLang } from "../params";

export const dynamic = "force-dynamic";

/** The SAMA-ready compliance report for one framework: GET ?frameworkId=…&format=xlsx|pdf&lang=ar|en. Audited. */
export const GET = apiRawRoute(async (req, ctx) => {
  const frameworkId = req.nextUrl.searchParams.get("frameworkId") ?? "";
  if (!frameworkId) throw new ValidationError("Choose a framework", { field: "frameworkId" });
  const file = await exportReport(ctx, {
    report: "sama",
    frameworkId,
    format: exportFormat(req.nextUrl.searchParams),
    lang: exportLang(req.nextUrl.searchParams),
  });
  return attachment(file.bytes, file.fileName, file.mimeType);
});
