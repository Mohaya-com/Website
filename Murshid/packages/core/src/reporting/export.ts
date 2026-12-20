import { renderPdf } from "@murshid/integrations";
import { z } from "zod";
import { config } from "../config";
import { audit, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError } from "../errors";
import { boardReportData, boardReportModel } from "./board-report";
import { reportHtml, reportWorkbook, type ReportModel } from "./model";
import { samaReportData, samaReportModel } from "./sama-report";

/**
 * Report exports (PLAN 5.2): the SAMA-ready report for one framework and the board report, as
 * XLSX or PDF, in Arabic or English. Every export is audited (`report.exported`). Files are built
 * on request, not stored: a report is a view of live records at a moment, and the audit entry
 * records who took which one and when.
 */

export const ReportExportSchema = z.discriminatedUnion("report", [
  z.object({ report: z.literal("sama"), frameworkId: z.uuid(), format: z.enum(["xlsx", "pdf"]), lang: z.enum(["ar", "en"]) }),
  z.object({ report: z.literal("board"), format: z.enum(["xlsx", "pdf"]), lang: z.enum(["ar", "en"]) }),
]);
export type ReportExportInput = z.infer<typeof ReportExportSchema>;

export interface ReportFile {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
}

const MIME = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
} as const;

/** Builds the report model (no file); the dashboard preview and the tests use it. */
export async function reportModel(ctx: RequestContext, raw: ReportExportInput, now: Date = new Date()): Promise<{ model: ReportModel; slug: string }> {
  const input = ReportExportSchema.parse(raw);
  requirePermission(ctx, "report:read");
  return withContext(ctx, async (tx) => {
    if (input.report === "sama") {
      const data = await samaReportData(tx, ctx, input.frameworkId, now);
      return { model: samaReportModel(data, input.lang), slug: `compliance-${data.framework.code.toLowerCase()}-${data.asOf}` };
    }
    const data = await boardReportData(tx, ctx, now);
    return { model: boardReportModel(data, input.lang), slug: `board-report-${data.dashboard.asOf}` };
  });
}

export async function exportReport(ctx: RequestContext, raw: ReportExportInput, now: Date = new Date()): Promise<ReportFile> {
  const input = ReportExportSchema.parse(raw);
  requirePermission(ctx, "report:export");
  const chromium = config().PDF_CHROMIUM_PATH;
  if (input.format === "pdf" && !chromium) throw new ConflictError("PDF rendering is not available on this server");
  const { model, slug } = await reportModel(ctx, input, now);
  const bytes = input.format === "xlsx" ? await reportWorkbook(model, now) : await renderPdf(reportHtml(model), chromium);
  if (!bytes) throw new ConflictError("PDF rendering is not available on this server");
  await withContext(ctx, (tx) =>
    audit(tx, ctx, {
      action: "report.exported",
      entityType: "report",
      entityId: input.report === "sama" ? input.frameworkId : null,
      metadata: { report: input.report, format: input.format, lang: input.lang, asOf: slug.slice(-10), bytes: bytes.length },
    }),
  );
  return { bytes, fileName: `${slug}-${input.lang}.${input.format}`, mimeType: MIME[input.format] };
}
