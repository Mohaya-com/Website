import { z } from "zod";
import { ITSM_RECORD_TYPES } from "./itsm";

/**
 * Compliance bridge rules (docs/ARCHITECTURE.md §14): ITSM records, filtered by their
 * attributes, are tagged to controls and feed KPIs and monthly evidence packages.
 */

/** Field → accepted values; every field must match. An empty filter matches every record. */
export const BridgeFilterSchema = z.record(
  z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,39}$/),
  z.array(z.union([z.string().max(100), z.number(), z.boolean()])).min(1).max(20),
);
export type BridgeFilter = z.infer<typeof BridgeFilterSchema>;
export type RecordFacts = Record<string, string | number | boolean | null | undefined>;

export function matchesFilter(filter: BridgeFilter, facts: RecordFacts): boolean {
  return Object.entries(filter).every(([field, values]) => {
    const v = facts[field];
    if (v === null || v === undefined) return false;
    return values.some((x) => String(x) === String(v));
  });
}

/** "<framework code>:<control code>", e.g. "SAMA-ITGF:3.4.1". */
export const ControlRefSchema = z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,39}:[0-9A-Za-z.-]{1,20}$/);

export function parseControlRef(ref: string): { framework: string; control: string } | null {
  const i = ref.indexOf(":");
  if (i <= 0 || !ControlRefSchema.safeParse(ref).success) return null;
  return { framework: ref.slice(0, i), control: ref.slice(i + 1) };
}

export const BridgeRuleInputSchema = z.object({
  name: z.object({ ar: z.string().trim().min(1).max(200), en: z.string().trim().min(1).max(200) }),
  recordType: z.enum(ITSM_RECORD_TYPES),
  filter: BridgeFilterSchema.default({}),
  controlRefs: z.array(ControlRefSchema).min(1).max(20),
  kpiCodes: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)).max(20).default([]),
  packages: z.boolean().default(true),
  isActive: z.boolean().default(true),
});
export type BridgeRuleInput = z.infer<typeof BridgeRuleInputSchema>;
