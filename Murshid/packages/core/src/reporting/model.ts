import { buildWorkbook, escapeHtml, type SheetSpec } from "@murshid/integrations";

/**
 * A report as data (PLAN 5.2). The SAMA and board reports are built once per language as a
 * ReportModel; the same model becomes the XLSX workbook (one sheet per table) and the HTML that
 * Chromium prints to PDF, so both files say the same thing. Arabic models are right-to-left
 * throughout: the workbook's sheets, the HTML's `dir` and the table column order.
 */

export type ReportLang = "ar" | "en";
export type CellValue = string | number | null;

export interface ReportTable {
  /** Sheet name in the workbook (at most 31 characters). */
  sheet: string;
  columns: Array<{ key: string; header: string; width?: number; numeric?: boolean; ltr?: boolean }>;
  rows: Array<Record<string, CellValue>>;
  /** Rows shown in the PDF; the workbook always has every row. */
  pdfLimit?: number;
}

export interface ReportBar {
  label: string;
  value: number | null;
  target: number | null;
}

export interface ReportSection {
  key: string;
  heading: string;
  paragraphs?: string[];
  /** Label/value pairs. */
  facts?: Array<[string, string]>;
  /** Horizontal bars on a 0–5 scale, with a target tick. */
  bars?: ReportBar[];
  table?: ReportTable;
}

export interface ReportModel {
  lang: ReportLang;
  title: string;
  subtitle: string;
  /** Label/value pairs for the cover. */
  meta: Array<[string, string]>;
  sections: ReportSection[];
  notes: string[];
  footer: string;
}

const NUM_FORMAT = (lang: ReportLang) => new Intl.NumberFormat(lang === "ar" ? "ar-SA-u-nu-latn" : "en-GB", { maximumFractionDigits: 1 });

export function formatNumber(value: number | null | undefined, lang: ReportLang): string {
  return value == null ? "—" : NUM_FORMAT(lang).format(value);
}

/** The workbook: a cover sheet (meta, facts and notes), then one sheet per table. */
export async function reportWorkbook(model: ReportModel, created: Date): Promise<Uint8Array> {
  const rtl = model.lang === "ar";
  const cover: SheetSpec = {
    name: rtl ? "الغلاف" : "Cover",
    rtl,
    columns: [
      { key: "label", header: model.title, width: 40 },
      { key: "value", header: model.subtitle, width: 70 },
    ],
    rows: [
      ...model.meta.map(([label, value]) => ({ label, value })),
      ...model.sections.flatMap((s) => [
        ...(s.facts?.length ? [{ label: "", value: "" }, { label: s.heading, value: "" }, ...s.facts.map(([label, value]) => ({ label, value }))] : []),
        ...(s.bars?.length ? [{ label: "", value: "" }, { label: s.heading, value: "" }, ...s.bars.map((b) => ({ label: b.label, value: `${formatNumber(b.value, model.lang)} / ${formatNumber(b.target, model.lang)}` }))] : []),
      ]),
      { label: "", value: "" },
      ...model.notes.map((value) => ({ label: rtl ? "ملاحظة" : "Note", value })),
    ],
  };
  const tables: SheetSpec[] = model.sections
    .filter((s): s is ReportSection & { table: ReportTable } => !!s.table)
    .map((s) => ({
      name: s.table.sheet,
      rtl,
      columns: s.table.columns.map((c) => ({ key: c.key, header: c.header, width: c.width })),
      rows: s.table.rows,
    }));
  return buildWorkbook([cover, ...tables], { title: model.title, created });
}

function barsHtml(bars: readonly ReportBar[], lang: ReportLang): string {
  const e = escapeHtml;
  const width = 300;
  const height = 14;
  const rtl = lang === "ar";
  const pos = (v: number) => Math.round(((rtl ? 5 - v : v) / 5) * width);
  const rows = bars
    .map((b) => {
      const w = b.value == null ? 0 : Math.round((b.value / 5) * width);
      const bar = w ? `<rect x="${rtl ? width - w : 0}" y="2" width="${w}" height="${height - 4}" fill="#0b2457"/>` : "";
      const tick = b.target == null ? "" : `<rect x="${Math.max(0, pos(b.target) - 1)}" y="0" width="2" height="${height}" fill="#c26a1a"/>`;
      const label = `${formatNumber(b.value, lang)} / ${formatNumber(b.target, lang)}`;
      return `<tr><td class="bar-label" dir="auto">${e(b.label)}</td><td class="bar"><svg width="${width}" height="${height}" aria-hidden="true"><rect x="0" y="2" width="${width}" height="${height - 4}" fill="#f8ebdd"/>${bar}${tick}</svg></td><td class="num">${e(label)}</td></tr>`;
    })
    .join("");
  return `<table class="bars">${rows}</table>`;
}

/** Self-contained HTML (no external assets) for Chromium to print. */
export function reportHtml(model: ReportModel): string {
  const e = escapeHtml;
  const rtl = model.lang === "ar";
  const cell = (v: CellValue, c: ReportTable["columns"][number]) => {
    const text = typeof v === "number" ? formatNumber(v, model.lang) : (v ?? "");
    const cls = c.numeric ? ` class="num"` : "";
    const dir = c.ltr ? ` dir="ltr"` : typeof v === "string" ? ` dir="auto"` : "";
    return `<td${cls}${dir}>${e(text)}</td>`;
  };
  const sections = model.sections
    .map((s) => {
      const parts = [`<h2>${e(s.heading)}</h2>`];
      for (const p of s.paragraphs ?? []) parts.push(`<p dir="auto">${e(p)}</p>`);
      if (s.facts?.length) parts.push(`<table class="facts">${s.facts.map(([k, v]) => `<tr><th scope="row">${e(k)}</th><td dir="auto">${e(v)}</td></tr>`).join("")}</table>`);
      if (s.bars?.length) parts.push(barsHtml(s.bars, model.lang));
      if (s.table) {
        const t = s.table;
        const rows = t.pdfLimit ? t.rows.slice(0, t.pdfLimit) : t.rows;
        parts.push(
          `<table class="data"><thead><tr>${t.columns.map((c) => `<th scope="col">${e(c.header)}</th>`).join("")}</tr></thead><tbody>${
            rows.map((r) => `<tr>${t.columns.map((c) => cell(r[c.key] ?? null, c)).join("")}</tr>`).join("") || `<tr><td colspan="${t.columns.length}">—</td></tr>`
          }</tbody></table>`,
        );
        if (t.pdfLimit && t.rows.length > t.pdfLimit)
          parts.push(`<p class="note">${e(rtl ? `يعرض التقرير أول ${t.pdfLimit} صفًا من ${t.rows.length}؛ القائمة الكاملة في ملف Excel.` : `Showing the first ${t.pdfLimit} of ${t.rows.length} rows; the workbook has them all.`)}</p>`);
      }
      return `<section data-key="${e(s.key)}">${parts.join("")}</section>`;
    })
    .join("");
  return `<!DOCTYPE html><html lang="${model.lang}" dir="${rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${e(model.title)}</title>
<style>
@page{size:A4;margin:16mm 14mm}
body{font-family:"Noto Naskh Arabic","Noto Sans Arabic","DejaVu Sans",sans-serif;font-size:9.5pt;color:#00143c;margin:0}
h1{font-size:17pt;margin:0 0 2pt}h2{font-size:12pt;margin:16pt 0 6pt;border-bottom:1px solid #db9a2f;break-after:avoid}
.subtitle{font-size:11pt;color:#3d4b6c;margin-bottom:10pt}
table{width:100%;border-collapse:collapse;margin-bottom:6pt}td,th{border:1px solid #e6d8cb;padding:3pt 4pt;vertical-align:top;text-align:start}
thead th{background:#00143c;color:#fef5ee}thead{display:table-header-group}tr{break-inside:avoid}
.facts th,.meta th{width:34%;background:#fef5ee;font-weight:600}
.num{text-align:end;font-variant-numeric:tabular-nums;white-space:nowrap}
.bars td{border:0;padding:1pt 4pt}.bar-label{width:34%}.bar{width:300px}
.note{font-size:8.5pt;color:#3d4b6c}.notes{margin-top:18pt;border-top:1px solid #db9a2f;padding-top:6pt}
footer{margin-top:18pt;font-size:8pt;color:#3d4b6c}
</style></head><body>
<h1>${e(model.title)}</h1><div class="subtitle">${e(model.subtitle)}</div>
<table class="meta">${model.meta.map(([k, v]) => `<tr><th scope="row">${e(k)}</th><td dir="auto">${e(v)}</td></tr>`).join("")}</table>
${sections}
<div class="notes">${model.notes.map((n) => `<p class="note">${e(n)}</p>`).join("")}</div>
<footer>${e(model.footer)}</footer>
</body></html>`;
}
