import { z } from "zod";
import type { LocalizedText } from "./locale";
import type { EvidenceStatus } from "./tasks";

/**
 * The setup wizard (ADR 0031): a Tenant Admin chooses the frameworks, the teams that answer for
 * each domain, uploads the documents the bank already has, sees what is missing, records what is
 * held elsewhere and hands the rest to people as tasks.
 */

export const SETUP_STEPS = ["frameworks", "teams", "documents", "gaps", "manual", "assign"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

export const SETUP_STATUSES = ["pending", "in_progress", "completed"] as const;
export type SetupStatus = (typeof SETUP_STATUSES)[number];

export function stepIndex(step: SetupStep): number {
  return SETUP_STEPS.indexOf(step);
}

/** The later of two steps: the furthest one reached stays reached. */
export function furthestStep(a: SetupStep, b: SetupStep): SetupStep {
  return stepIndex(a) >= stepIndex(b) ? a : b;
}

// ---------------------------------------------------------------------------------------------
// Document types

/**
 * The kinds of document a maturity criterion asks for (`evidence:` in a framework pack). A pack
 * may name others; they keep working and read as their key until a label is added here.
 */
export const DOCUMENT_TYPES = [
  "policy",
  "standard",
  "procedure",
  "approval-record",
  "monitoring-report",
  "audit-report",
  "kpi-report",
] as const;
export type KnownDocumentType = (typeof DOCUMENT_TYPES)[number];

export const DocumentTypeSchema = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9-]{1,39}$/, "Unknown document type");

const DOCUMENT_TYPE_LABELS: Record<KnownDocumentType, LocalizedText> = {
  policy: { ar: "سياسة", en: "Policy" },
  standard: { ar: "معيار", en: "Standard" },
  procedure: { ar: "إجراء", en: "Procedure" },
  "approval-record": { ar: "محضر اعتماد", en: "Approval record" },
  "monitoring-report": { ar: "تقرير رصد الالتزام", en: "Compliance monitoring report" },
  "audit-report": { ar: "تقرير تدقيق", en: "Audit report" },
  "kpi-report": { ar: "تقرير مؤشرات الأداء", en: "KPI report" },
};

export function isKnownDocumentType(type: string): type is KnownDocumentType {
  return (DOCUMENT_TYPES as readonly string[]).includes(type);
}

/** A label for any document type; unknown ones read as their key ("risk-register" → "Risk register"). */
export function documentTypeLabel(type: string): LocalizedText {
  if (isKnownDocumentType(type)) return DOCUMENT_TYPE_LABELS[type];
  const words = type.replaceAll("-", " ");
  const en = words.charAt(0).toUpperCase() + words.slice(1);
  return { ar: en, en };
}

/** Known types first, in catalogue order, then the rest alphabetically. */
export function sortDocumentTypes(types: Iterable<string>): string[] {
  const order = (t: string) => (isKnownDocumentType(t) ? DOCUMENT_TYPES.indexOf(t) : DOCUMENT_TYPES.length);
  return [...new Set(types)].sort((a, b) => order(a) - order(b) || a.localeCompare(b));
}

// ---------------------------------------------------------------------------------------------
// The checklist

export interface ChecklistCriterion {
  id: string;
  level: number;
  /** NULL: the criterion applies to every control of the framework. */
  controlId: string | null;
  evidenceTypes: readonly string[];
}

/**
 * The document types a control needs to reach `targetLevel`: every type named by a criterion of
 * level 1 to the target that applies to the control. Level 0 criteria are ignored (nothing to show).
 */
export function requiredDocumentTypes(criteria: readonly ChecklistCriterion[], controlId: string, targetLevel: number): string[] {
  const types = criteria
    .filter((c) => c.level > 0 && c.level <= targetLevel && (c.controlId === null || c.controlId === controlId))
    .flatMap((c) => c.evidenceTypes);
  return sortDocumentTypes(types);
}

/** The criteria a document of `type` helps prove for a control, so its evidence counts toward maturity. */
export function criteriaForDocument(
  criteria: readonly ChecklistCriterion[],
  controlId: string,
  type: string,
  targetLevel: number,
): string[] {
  return criteria
    .filter(
      (c) =>
        c.level > 0 && c.level <= targetLevel && (c.controlId === null || c.controlId === controlId) && c.evidenceTypes.includes(type),
    )
    .map((c) => c.id);
}

/**
 * Where one required document stands, best first:
 * - approved, submitted, draft: the bank holds it (the record's own status);
 * - exempt: it does not apply to this control, with a recorded reason;
 * - assigned: missing, and an open task asks someone for it;
 * - missing: nobody has it or has been asked for it.
 */
export const CHECKLIST_STATES = ["approved", "submitted", "draft", "exempt", "assigned", "missing"] as const;
export type ChecklistState = (typeof CHECKLIST_STATES)[number];

export function checklistState(input: {
  evidence: readonly EvidenceStatus[];
  exempt: boolean;
  openTask: boolean;
}): ChecklistState {
  for (const status of ["approved", "submitted", "draft"] as const) {
    if (input.evidence.includes(status)) return status;
  }
  if (input.exempt) return "exempt";
  return input.openTask ? "assigned" : "missing";
}

/** Held: the bank has the document (whatever its review status). */
export function isHeld(state: ChecklistState): boolean {
  return state === "approved" || state === "submitted" || state === "draft";
}

/** A gap: needed, not held and not exempt. */
export function isGap(state: ChecklistState): boolean {
  return state === "missing" || state === "assigned";
}

export interface ChecklistSummary {
  required: number;
  held: number;
  exempt: number;
  assigned: number;
  missing: number;
  /** Held or exempt, as a share of the required documents (0–100); 100 when nothing is required. */
  percent: number;
}

export function summarizeChecklist(states: readonly ChecklistState[]): ChecklistSummary {
  const held = states.filter(isHeld).length;
  const exempt = states.filter((s) => s === "exempt").length;
  const assigned = states.filter((s) => s === "assigned").length;
  const missing = states.filter((s) => s === "missing").length;
  const required = states.length;
  return {
    required,
    held,
    exempt,
    assigned,
    missing,
    percent: required ? Math.round(((held + exempt) / required) * 100) : 100,
  };
}
