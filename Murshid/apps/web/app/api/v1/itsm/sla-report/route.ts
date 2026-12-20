import { ValidationError } from "@murshid/core";
import { slaReportWorkbook } from "@murshid/core/itsm";
import { isLocale } from "@murshid/shared";
import { apiRawRoute } from "@/lib/api";
import { attachment } from "@/lib/download";

export const dynamic = "force-dynamic";

/** The monthly SLA report as a workbook: GET ?month=YYYY-MM&locale=ar|en. */
export const GET = apiRawRoute(async (req, ctx) => {
  const month = req.nextUrl.searchParams.get("month") ?? "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError("Use a month like 2027-03", { field: "month" });
  const l = req.nextUrl.searchParams.get("locale");
  const locale = l && isLocale(l) ? l : "ar";
  const bytes = await slaReportWorkbook(ctx, month, locale);
  return attachment(bytes, `sla-report-${month}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
});
