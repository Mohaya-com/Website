import type { LocalizedText } from "@murshid/shared";
import { z } from "zod";

/**
 * Template bodies and placeholder resolution (pure; PLAN 5.4). A body is a list of sections with
 * bilingual text; `{{name}}` marks a value the tenant supplies. Resolution never drops a missing
 * placeholder silently: it stays visible as `[[name]]` and is reported, so a reviewer sees what is
 * still to be filled before approving.
 */

const LocalizedSchema = z.object({ ar: z.string(), en: z.string() });

export const TemplateSectionSchema = z.object({
  key: z.string().regex(/^[a-z0-9_-]+$/),
  heading: LocalizedSchema,
  body: LocalizedSchema,
  table: z
    .object({
      headers: z.array(LocalizedSchema).min(1).max(10),
      rows: z.array(z.array(LocalizedSchema)).max(100),
    })
    .optional(),
});
export const TemplateBodySchema = z.object({ sections: z.array(TemplateSectionSchema).min(1).max(40) });
export type TemplateSection = z.infer<typeof TemplateSectionSchema>;
export type TemplateBody = z.infer<typeof TemplateBodySchema>;

export const PLACEHOLDER_PATTERN = /\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g;
const NAME = /^[a-z][a-z0-9_]*$/;

export type PlaceholderValues = Record<string, LocalizedText>;

function textsOf(body: TemplateBody): string[] {
  return body.sections.flatMap((s) => [
    s.heading.ar,
    s.heading.en,
    s.body.ar,
    s.body.en,
    ...(s.table ? [...s.table.headers, ...s.table.rows.flat()].flatMap((c) => [c.ar, c.en]) : []),
  ]);
}

/** Placeholder names in order of first use. */
export function extractPlaceholders(body: TemplateBody): string[] {
  const seen: string[] = [];
  for (const text of textsOf(body)) {
    for (const m of text.matchAll(PLACEHOLDER_PATTERN)) if (!seen.includes(m[1]!)) seen.push(m[1]!);
  }
  return seen;
}

export function isPlaceholderName(name: string): boolean {
  return NAME.test(name);
}

/** Replaces placeholders in one text; unknown or empty values stay visible as [[name]]. */
export function resolveText(text: string, values: PlaceholderValues, lang: "ar" | "en", missing?: Set<string>): string {
  return text.replace(PLACEHOLDER_PATTERN, (_, name: string) => {
    const value = values[name]?.[lang]?.trim();
    if (value) return value;
    missing?.add(name);
    return `[[${name}]]`;
  });
}

export interface ResolvedBody {
  content: TemplateBody;
  /** Placeholders with no value in at least one language. */
  missing: string[];
}

/** Resolves a whole body in both languages. Text outside placeholders is unchanged. */
export function resolveBody(body: TemplateBody, values: PlaceholderValues): ResolvedBody {
  const missing = new Set<string>();
  const loc = (x: LocalizedText): LocalizedText => ({
    ar: resolveText(x.ar, values, "ar", missing),
    en: resolveText(x.en, values, "en", missing),
  });
  const content: TemplateBody = {
    sections: body.sections.map((s) => ({
      key: s.key,
      heading: loc(s.heading),
      body: loc(s.body),
      ...(s.table ? { table: { headers: s.table.headers.map(loc), rows: s.table.rows.map((r) => r.map(loc)) } } : {}),
    })),
  };
  const order = extractPlaceholders(body);
  return { content, missing: order.filter((n) => missing.has(n)) };
}

/** Keeps only values for the body's placeholders, trimmed; drops empty ones. */
export function cleanValues(body: TemplateBody, values: PlaceholderValues): PlaceholderValues {
  const names = new Set(extractPlaceholders(body));
  const out: PlaceholderValues = {};
  for (const [name, v] of Object.entries(values)) {
    if (!names.has(name)) continue;
    const ar = v.ar?.trim() ?? "";
    const en = v.en?.trim() ?? "";
    if (ar || en) out[name] = { ar, en };
  }
  return out;
}

/** Appends tailoring notes (extra paragraphs) to the sections they name. Unknown keys are ignored. */
export function applySectionNotes(body: TemplateBody, notes: ReadonlyArray<{ sectionKey: string; text: LocalizedText }>): TemplateBody {
  return {
    sections: body.sections.map((s) => {
      const extra = notes.filter((n) => n.sectionKey === s.key);
      if (!extra.length) return s;
      const join = (lang: "ar" | "en") => [s.body[lang], ...extra.map((n) => n.text[lang])].filter((x) => x.trim()).join("\n");
      return { ...s, body: { ar: join("ar"), en: join("en") } };
    }),
  };
}

/** Paragraphs of a section body (one per line, empty lines dropped). */
export function paragraphs(text: string): string[] {
  return text
    .split("\n")
    .map((p) => p.trim())
    .filter(Boolean);
}

export interface SectionChange {
  key: string;
  heading: LocalizedText;
  change: "added" | "removed" | "changed";
}

/** Which sections differ between two versions (for the version history). */
export function diffSections(before: TemplateBody, after: TemplateBody): SectionChange[] {
  const out: SectionChange[] = [];
  const prev = new Map(before.sections.map((s) => [s.key, s]));
  const next = new Map(after.sections.map((s) => [s.key, s]));
  for (const s of after.sections) {
    const old = prev.get(s.key);
    if (!old) out.push({ key: s.key, heading: s.heading, change: "added" });
    else if (JSON.stringify(old) !== JSON.stringify(s)) out.push({ key: s.key, heading: s.heading, change: "changed" });
  }
  for (const s of before.sections) if (!next.has(s.key)) out.push({ key: s.key, heading: s.heading, change: "removed" });
  return out;
}
