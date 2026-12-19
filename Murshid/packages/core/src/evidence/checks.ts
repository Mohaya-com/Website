import { addDays, type LocalizedText } from "@murshid/shared";

/**
 * Deterministic evidence checks (PLAN 3.6): the part of the coach that needs no model. They look
 * at the file and its metadata only; reading the content is the AI coach's job.
 */

/** File types accepted as evidence, by extension. Everything is served back as a download. */
export const EVIDENCE_FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
  html: "text/html",
  json: "application/json",
  xml: "application/xml",
  log: "text/plain",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot < 0 ? "" : fileName.slice(dot + 1).toLowerCase();
}

/** The content type stored for a file: from its extension, never from what the browser claimed. */
export function evidenceMimeType(fileName: string): string | null {
  return EVIDENCE_FILE_TYPES[extensionOf(fileName)] ?? null;
}

export type CheckSeverity = "ok" | "info" | "warning" | "problem";

export interface EvidenceCheck {
  key: string;
  severity: CheckSeverity;
  text: LocalizedText;
}

export interface CheckFacts {
  kind: "file" | "link" | "system_record" | "itsm_package";
  fileName: string | null;
  sizeBytes: number | null;
  /** null = the format can't be read as text; "" = readable but empty. */
  excerpt: string | null;
  externalUrl: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  validUntil: string | null;
  /** Evidence numbers that hold the same file (same SHA-256). */
  duplicates: number[];
  hasRequirement: boolean;
  today: string;
  /** Days before validUntil that count as "expires soon". */
  warningDays: number;
  /** Evidence older than this many months reads as stale. */
  staleMonths?: number;
}

const ref = (n: number) => `E-${String(n).padStart(4, "0")}`;

function monthsBetween(from: string, to: string): number {
  const [fy, fm] = from.split("-").map(Number) as [number, number];
  const [ty, tm] = to.split("-").map(Number) as [number, number];
  return (ty - fy) * 12 + (tm - fm);
}

/** Runs every deterministic check; the order is the order the coach shows them. */
export function runChecks(f: CheckFacts): EvidenceCheck[] {
  const checks: EvidenceCheck[] = [];
  const add = (key: string, severity: CheckSeverity, ar: string, en: string) => checks.push({ key, severity, text: { ar, en } });

  if (f.kind === "file") {
    if (f.excerpt == null) {
      add("readable", "info", "لا يمكن قراءة نص هذا النوع من الملفات؛ سيفتحه المراجع بنفسه.", "This file type can't be read as text; the reviewer will open it.");
    } else if (f.excerpt.trim().length < 40) {
      add("readable", "warning", "الملف لا يحتوي نصًا يمكن قراءته تقريبًا. إن كان صورة ممسوحة فأرفق نسخة نصية إن أمكن.", "The file has almost no readable text. If it is a scan, attach a text version if you can.");
    } else {
      add("readable", "ok", "نص الملف مقروء.", "The file's text is readable.");
    }
    if (f.sizeBytes === 0) add("empty", "problem", "الملف فارغ.", "The file is empty.");
  } else if (f.kind === "link") {
    add("link", "info", "دليل على شكل رابط: تأكد أن المراجع يملك صلاحية فتحه.", "Evidence given as a link: make sure the reviewer can open it.");
  }

  if (f.duplicates.length) {
    const list = f.duplicates.map(ref).join("، ");
    add("duplicate", "warning", `الملف نفسه مرفوع مسبقًا في ${list}.`, `The same file was already uploaded as ${f.duplicates.map(ref).join(", ")}.`);
  }

  if (!f.hasRequirement) {
    add("requirement", "info", "الدليل غير مربوط ببند دليل مطلوب، فلن يُحتسب لإغلاق مهمة.", "The evidence is not linked to a required item, so it won't count toward closing a task.");
  }

  if (f.periodStart && f.periodEnd && f.periodStart > f.periodEnd) {
    add("period", "problem", "تاريخ بداية الفترة بعد نهايتها.", "The period starts after it ends.");
  } else if (!f.periodEnd) {
    add("period", "info", "لم تُحدَّد الفترة التي يغطيها الدليل.", "The period the evidence covers is not stated.");
  } else if (f.periodEnd > f.today) {
    add("period", "warning", "نهاية الفترة في المستقبل: الدليل يصف عملًا لم يكتمل بعد.", "The period ends in the future: the evidence describes work not yet complete.");
  } else if (monthsBetween(f.periodEnd, f.today) > (f.staleMonths ?? 12)) {
    add("period", "warning", "الفترة التي يغطيها الدليل قديمة؛ قد يطلب المراجع دليلًا أحدث.", "The period is old; the reviewer may ask for more recent evidence.");
  } else {
    add("period", "ok", "الفترة حديثة.", "The period is recent.");
  }

  if (!f.validUntil) {
    add("valid_until", "info", "لا يوجد تاريخ انتهاء؛ سيبقى الدليل صالحًا حتى يُستبدل.", "No expiry date; the evidence stays valid until replaced.");
  } else if (f.validUntil < f.today) {
    add("valid_until", "problem", "تاريخ صلاحية الدليل مضى.", "The evidence's validity date has passed.");
  } else if (f.validUntil <= addDays(f.today, f.warningDays)) {
    add("valid_until", "warning", "تنتهي صلاحية الدليل قريبًا؛ خطط لتجديده.", "The evidence expires soon; plan its renewal.");
  } else {
    add("valid_until", "ok", "تاريخ الصلاحية مناسب.", "The validity date is fine.");
  }
  return checks;
}

/** Days are counted in the tenant's calendar; a date-only `validUntil` is valid through that day. */
export function expiresAt(validUntil: Date | null): Date | null {
  return validUntil ? new Date(validUntil.getTime() + 24 * 3600 * 1000) : null;
}
