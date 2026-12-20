import { ValidationError } from "@murshid/core";
import { exportAuditEntries } from "@murshid/core/audit";
import { apiRawRoute } from "@/lib/api";
import { attachment } from "@/lib/download";

export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The filtered audit log as CSV or XLSX: GET ?format=csv|xlsx&lang=ar|en plus the viewer's
 * filters (action, type, id, actor, from, to). The export itself is audited.
 */
export const GET = apiRawRoute(async (req, ctx) => {
  const p = req.nextUrl.searchParams;
  const format = p.get("format") ?? "csv";
  if (format !== "csv" && format !== "xlsx") throw new ValidationError("Use format csv or xlsx", { field: "format" });
  const day = (name: string) => {
    const v = p.get(name);
    if (!v) return undefined;
    if (!DAY.test(v)) throw new ValidationError("Use a date like 2027-03-10", { field: name });
    return v;
  };
  const file = await exportAuditEntries(
    ctx,
    {
      action: p.get("action") || undefined,
      entityType: p.get("type") || undefined,
      entityId: p.get("id") || undefined,
      actorId: p.get("actor") || undefined,
      from: day("from"),
      to: day("to"),
    },
    { format, lang: p.get("lang") === "en" ? "en" : "ar" },
  );
  return attachment(file.bytes, file.fileName, file.mimeType);
});
