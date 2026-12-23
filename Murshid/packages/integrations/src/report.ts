import ExcelJS from "exceljs";

/**
 * Report files for evidence packages: an XLSX workbook (ExcelJS, MIT) and an optional PDF
 * rendered from HTML by a local Chromium (playwright-core, Apache-2.0). Both are deterministic
 * for the same input apart from the timestamps the caller passes in.
 */

export interface SheetColumn {
  key: string;
  header: string;
  width?: number;
}

export interface SheetSpec {
  name: string;
  columns: SheetColumn[];
  rows: Array<Record<string, string | number | boolean | Date | null | undefined>>;
  /** Right-to-left sheet (Arabic). */
  rtl?: boolean;
}

export interface WorkbookMeta {
  title: string;
  /** Fixed creation time, so the same input gives the same file. */
  created: Date;
}

/** Builds an XLSX workbook with a bold, frozen header row on each sheet. */
export async function buildWorkbook(sheets: readonly SheetSpec[], meta: WorkbookMeta): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "QuPetra";
  wb.title = meta.title;
  wb.created = meta.created;
  wb.modified = meta.created;
  for (const spec of sheets) {
    const ws = wb.addWorksheet(spec.name.slice(0, 31), { views: [{ state: "frozen", ySplit: 1, rightToLeft: !!spec.rtl }] });
    ws.columns = spec.columns.map((c) => ({ key: c.key, header: c.header, width: c.width ?? Math.max(12, c.header.length + 4) }));
    ws.getRow(1).font = { bold: true };
    for (const row of spec.rows) ws.addRow(Object.fromEntries(spec.columns.map((c) => [c.key, row[c.key] ?? null])));
  }
  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

/** Reads a workbook back (tests and imports): sheet name → rows of cell values. */
export async function readWorkbook(bytes: Uint8Array): Promise<Record<string, unknown[][]>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  const out: Record<string, unknown[][]> = {};
  wb.eachSheet((ws) => {
    const rows: unknown[][] = [];
    ws.eachRow((row) => rows.push((row.values as unknown[]).slice(1)));
    out[ws.name] = rows;
  });
  return out;
}

/** Which sheets are right-to-left (tests): sheet name → rightToLeft. */
export async function workbookDirections(bytes: Uint8Array): Promise<Record<string, boolean>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  const out: Record<string, boolean> = {};
  wb.eachSheet((ws) => {
    out[ws.name] = !!ws.views[0]?.rightToLeft;
  });
  return out;
}

/**
 * Renders HTML to an A4 PDF with Chromium at `chromiumPath`. Returns null when no path is set or
 * the browser can't start: a PDF is a convenience, never required.
 */
export async function renderPdf(html: string, chromiumPath: string | undefined): Promise<Uint8Array | null> {
  if (!chromiumPath) return null;
  let browser: import("playwright-core").Browser | undefined;
  try {
    const { chromium } = await import("playwright-core");
    browser = await chromium.launch({ executablePath: chromiumPath, args: ["--no-sandbox"], headless: true });
    const page = await browser.newPage({ javaScriptEnabled: false });
    // Offline: the report is self-contained, nothing may be fetched.
    await page.route("**/*", (route) => (route.request().url().startsWith("data:") ? route.continue() : route.abort()));
    await page.setContent(html, { waitUntil: "load" });
    const pdf = await page.pdf({ format: "A4", printBackground: true, margin: { top: "16mm", bottom: "16mm", left: "12mm", right: "12mm" } });
    return new Uint8Array(pdf);
  } catch {
    return null;
  } finally {
    await browser?.close().catch(() => undefined);
  }
}

/** Escapes text for HTML. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
