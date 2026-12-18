import type { FrameworkPack, PackControl } from "./schema";

/**
 * A flat, comparable view of a framework's content. Built from a pack or from the database, so
 * the importer can diff the two and the hash ignores formatting.
 */
export type Text = { ar: string; en: string };
export type Status = "official" | "working" | "pending";

export interface NormalizedFramework {
  framework: {
    code: string;
    version: string;
    name: Text;
    issuer: Text;
    description: Text | null;
    status: "draft" | "published";
    isStub: boolean;
    effectiveDate: string | null;
    sourceNote: string | null;
  };
  domains: Record<string, { code: string; title: Text; titleStatus: Status; sortOrder: number }>;
  controls: Record<
    string,
    {
      code: string;
      domainCode: string;
      parentCode: string | null;
      title: Text;
      titleStatus: Status;
      principle: Text | null;
      objective: Text | null;
      textStatus: Status;
      sortOrder: number;
    }
  >;
  /** Keyed "<control code>#<requirement code>". */
  requirements: Record<
    string,
    {
      controlCode: string;
      code: string;
      type: string;
      text: Text;
      textStatus: Status;
      evidenceHints: string[];
      sortOrder: number;
    }
  >;
  maturityModel: { name: Text } | null;
  /** Keyed by level number as a string. */
  levels: Record<string, { level: number; name: Text; description: Text | null; textStatus: Status }>;
  criteria: Record<
    string,
    {
      code: string;
      level: number;
      controlCode: string | null;
      text: Text;
      textStatus: Status;
      evidenceTypes: string[];
      sortOrder: number;
    }
  >;
  /** Keyed "<from control code>-><to ref>". */
  mappings: Record<
    string,
    { fromControlCode: string; toRef: string; relation: string; strength: number | null }
  >;
}

const text = (t: { ar?: string; en?: string } | undefined | null): Text | null =>
  t ? { ar: t.ar ?? "", en: t.en ?? "" } : null;

export function normalizePack(pack: FrameworkPack): NormalizedFramework {
  const out: NormalizedFramework = {
    framework: {
      code: pack.code,
      version: pack.version,
      name: text(pack.name)!,
      issuer: text(pack.issuer)!,
      description: text(pack.description),
      status: pack.status,
      isStub: pack.stub,
      effectiveDate: pack.effectiveDate ?? null,
      sourceNote: pack.sourceNote ?? null,
    },
    domains: {},
    controls: {},
    requirements: {},
    maturityModel: null,
    levels: {},
    criteria: {},
    mappings: {},
  };
  let controlOrder = 0;
  pack.domains.forEach((d, di) => {
    out.domains[d.code] = { code: d.code, title: text(d.title)!, titleStatus: d.titleStatus, sortOrder: di };
    const walk = (controls: PackControl[], parentCode: string | null) => {
      for (const c of controls) {
        out.controls[c.code] = {
          code: c.code,
          domainCode: d.code,
          parentCode,
          title: text(c.title)!,
          titleStatus: c.titleStatus,
          principle: text(c.principle),
          objective: text(c.objective),
          textStatus: c.textStatus,
          sortOrder: controlOrder++,
        };
        c.requirements.forEach((r, ri) => {
          out.requirements[`${c.code}#${r.code}`] = {
            controlCode: c.code,
            code: r.code,
            type: r.type,
            text: text(r.text)!,
            textStatus: r.textStatus,
            evidenceHints: r.evidence,
            sortOrder: ri,
          };
        });
        walk(c.controls, c.code);
      }
    };
    walk(d.controls, null);
  });
  if (pack.maturityModel) {
    out.maturityModel = {
      name: text(pack.maturityModel.name) ?? { ar: "نموذج النضج", en: "Maturity model" },
    };
    for (const l of pack.maturityModel.levels) {
      out.levels[String(l.level)] = {
        level: l.level,
        name: text(l.name)!,
        description: text(l.description),
        textStatus: l.textStatus,
      };
    }
    pack.maturityModel.criteria.forEach((c, ci) => {
      out.criteria[c.code] = {
        code: c.code,
        level: c.level,
        controlCode: c.control ?? null,
        text: text(c.text)!,
        textStatus: c.textStatus,
        evidenceTypes: c.evidence,
        sortOrder: ci,
      };
    });
  }
  for (const m of pack.mappings) {
    const fromControlCode = m.from.slice(m.from.indexOf(":") + 1);
    out.mappings[`${fromControlCode}->${m.to}`] = {
      fromControlCode,
      toRef: m.to,
      relation: m.relation,
      strength: m.strength ?? null,
    };
  }
  return out;
}

/** JSON with sorted keys, so equal content always serializes the same way. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

export type DiffKind =
  "framework" | "domain" | "control" | "requirement" | "maturity_model" | "level" | "criterion" | "mapping";

export interface DiffEntry {
  kind: DiffKind;
  key: string;
  /** Fields that differ, for changed entries. */
  fields?: string[];
}

export interface FrameworkDiff {
  added: DiffEntry[];
  changed: DiffEntry[];
  removed: DiffEntry[];
}

function diffRecord<T extends object>(
  kind: DiffKind,
  before: Record<string, T>,
  after: Record<string, T>,
  diff: FrameworkDiff,
  ignore: string[] = [],
) {
  for (const key of Object.keys(after).sort(naturalCompare)) {
    const b = before[key];
    const a = after[key]!;
    if (!b) diff.added.push({ kind, key });
    else {
      const fields = Object.keys(a)
        .filter((f) => !ignore.includes(f))
        .filter(
          (f) =>
            stableStringify((a as Record<string, unknown>)[f]) !==
            stableStringify((b as Record<string, unknown>)[f]),
        );
      if (fields.length > 0) diff.changed.push({ kind, key, fields });
    }
  }
  for (const key of Object.keys(before).sort(naturalCompare)) {
    if (!(key in after)) diff.removed.push({ kind, key });
  }
}

/** Compares two versions of a framework's content. `before` null means everything is new. */
export function diffFrameworks(
  before: NormalizedFramework | null,
  after: NormalizedFramework,
  options: { ignoreVersion?: boolean } = {},
): FrameworkDiff {
  const diff: FrameworkDiff = { added: [], changed: [], removed: [] };
  const empty: NormalizedFramework = {
    ...after,
    domains: {},
    controls: {},
    requirements: {},
    maturityModel: null,
    levels: {},
    criteria: {},
    mappings: {},
  };
  const b = before ?? empty;
  if (!before) diff.added.push({ kind: "framework", key: after.framework.code });
  else
    diffRecord(
      "framework",
      { [b.framework.code]: b.framework },
      { [after.framework.code]: after.framework },
      diff,
      options.ignoreVersion ? ["version"] : [],
    );
  diffRecord("domain", b.domains, after.domains, diff);
  diffRecord("control", b.controls, after.controls, diff);
  diffRecord("requirement", b.requirements, after.requirements, diff);
  diffRecord(
    "maturity_model",
    b.maturityModel ? { model: b.maturityModel } : {},
    after.maturityModel ? { model: after.maturityModel } : {},
    diff,
  );
  diffRecord("level", b.levels, after.levels, diff);
  diffRecord("criterion", b.criteria, after.criteria, diff);
  diffRecord("mapping", b.mappings, after.mappings, diff);
  return diff;
}

export function isEmptyDiff(diff: FrameworkDiff): boolean {
  return diff.added.length === 0 && diff.changed.length === 0 && diff.removed.length === 0;
}

/** Orders "3.3.10" after "3.3.9". */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}
