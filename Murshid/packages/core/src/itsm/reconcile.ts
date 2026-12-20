/**
 * CMDB reconciliation (PLAN 4.7): compares a discovery export (CSV) with the CMDB by CI name.
 * Pure: parsing and comparison only; the service stores the report and applies it on request.
 */

export const DISCOVERY_COLUMNS = ["name", "ci_class", "environment", "status", "ip", "os", "version"] as const;
export type DiscoveryColumn = (typeof DISCOVERY_COLUMNS)[number];
export type DiscoveryRow = Partial<Record<DiscoveryColumn, string>> & { name: string };

/** Parses CSV with a header row (RFC 4180 quoting). Unknown columns are ignored. */
export function parseCsv(text: string): { rows: DiscoveryRow[]; errors: string[] } {
  const records = splitCsv(text.replace(/^\uFEFF/, ""));
  const errors: string[] = [];
  if (!records.length) return { rows: [], errors: ["The file is empty"] };
  const header = records[0]!.map((h) => h.trim().toLowerCase());
  if (!header.includes("name")) return { rows: [], errors: ["The header has no 'name' column"] };
  const rows: DiscoveryRow[] = [];
  const seen = new Set<string>();
  records.slice(1).forEach((cells, i) => {
    if (cells.every((c) => !c.trim())) return;
    const row: Record<string, string> = {};
    header.forEach((h, j) => {
      if ((DISCOVERY_COLUMNS as readonly string[]).includes(h)) row[h] = (cells[j] ?? "").trim();
    });
    if (!row.name) {
      errors.push(`Row ${i + 2}: no name`);
      return;
    }
    if (seen.has(row.name.toLowerCase())) {
      errors.push(`Row ${i + 2}: ${row.name} is listed twice`);
      return;
    }
    seen.add(row.name.toLowerCase());
    rows.push(row as DiscoveryRow);
  });
  return { rows, errors };
}

function splitCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    out.push(row);
  }
  return out;
}

export interface CmdbRecord {
  id: string;
  name: string;
  ciClass: string;
  environment: string;
  status: string;
  attributes: Record<string, unknown>;
}

export interface Drift {
  name: string;
  ciId: string;
  field: DiscoveryColumn;
  cmdb: string | null;
  discovered: string;
}

export interface ReconcileReport {
  total: number;
  matched: string[];
  drifted: Drift[];
  /** In the CMDB (in scope) but not discovered. */
  missing: string[];
  /** Discovered but not in the CMDB. */
  unknown: string[];
}

const FIELD: Record<Exclude<DiscoveryColumn, "name">, (c: CmdbRecord) => string | null> = {
  ci_class: (c) => c.ciClass,
  environment: (c) => c.environment,
  status: (c) => c.status,
  ip: (c) => str(c.attributes.ip),
  os: (c) => str(c.attributes.os),
  version: (c) => str(c.attributes.version),
};

function str(v: unknown): string | null {
  return v === undefined || v === null || v === "" ? null : String(v);
}

/**
 * Compares discovered rows with CMDB records by name (case-insensitive). Empty discovered cells
 * are not compared. `inScope` decides which CMDB records count as missing when not discovered
 * (discovery tools see servers and devices, not business services).
 */
export function reconcile(cmdb: readonly CmdbRecord[], discovered: readonly DiscoveryRow[], inScope: (c: CmdbRecord) => boolean = () => true): ReconcileReport {
  const byName = new Map(cmdb.map((c) => [c.name.toLowerCase(), c]));
  const report: ReconcileReport = { total: discovered.length, matched: [], drifted: [], missing: [], unknown: [] };
  const found = new Set<string>();
  for (const row of discovered) {
    const ci = byName.get(row.name.toLowerCase());
    if (!ci) {
      report.unknown.push(row.name);
      continue;
    }
    found.add(ci.id);
    const drifts: Drift[] = [];
    for (const field of Object.keys(FIELD) as Array<keyof typeof FIELD>) {
      const value = row[field]?.trim();
      if (!value) continue;
      const current = FIELD[field](ci);
      if ((current ?? "").toLowerCase() !== value.toLowerCase()) drifts.push({ name: ci.name, ciId: ci.id, field, cmdb: current, discovered: value });
    }
    if (drifts.length) report.drifted.push(...drifts);
    else report.matched.push(ci.name);
  }
  report.missing = cmdb.filter((c) => !found.has(c.id) && inScope(c)).map((c) => c.name).sort();
  return report;
}
