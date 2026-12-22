import type { ChecklistState, ChecklistSummary, EvidenceStatus, LocalizedText, TaskStatus } from "@murshid/shared";

/** Types of the setup wizard (ADR 0031), shared by its services and its recommendations. */

export interface FrameworkVersionChoice {
  version: string;
  status: string;
  isStub: boolean;
  /** The pack's effective date (ISO date), if it gives one. */
  effectiveDate: string | null;
  domainCount: number;
  controlCount: number;
}

export interface FrameworkChoice {
  code: string;
  /** The version in use: the one chosen, else the newest. */
  version: string;
  /** Whether the admin picked `version` (rather than following the newest). */
  versionChosen: boolean;
  /** Every version that isn't retired, newest first. */
  versions: FrameworkVersionChoice[];
  name: LocalizedText;
  issuer: LocalizedText;
  description: LocalizedText | null;
  /** A stub: the official content has not been imported yet. */
  isStub: boolean;
  domainCount: number;
  controlCount: number;
  selected: boolean;
}

export interface DomainResponsibilityRow {
  frameworkCode: string;
  frameworkName: LocalizedText;
  domainCode: string;
  title: LocalizedText;
  titleStatus: string;
  controlCount: number;
  groupId: string | null;
  ownerId: string | null;
}

export interface SetupPeople {
  groups: Array<{ id: string; code: string; name: LocalizedText; kind: string; memberCount: number }>;
  members: Array<{ id: string; name: string; email: string; jobTitle: LocalizedText | null }>;
}

/** A maturity criterion that asks for a document, as the pack words it. */
export interface ChecklistCriterionText {
  code: string;
  level: number;
  text: LocalizedText;
  textStatus: string;
}

export interface ChecklistItem {
  documentType: string;
  label: LocalizedText;
  /** The criteria up to the target level that ask for this document. */
  criteria: ChecklistCriterionText[];
  state: ChecklistState;
  /** The best record held for it, if any. */
  evidence: { id: string; number: number; status: EvidenceStatus } | null;
  exemption: { reason: string } | null;
  /** An open task that asks for it. */
  task: { id: string; number: number; status: TaskStatus } | null;
}

export interface ChecklistControl {
  id: string;
  code: string;
  title: LocalizedText;
  titleStatus: string;
  /** The subdomain: the control this one sits under, when the pack nests controls. */
  parent: { code: string; title: LocalizedText; titleStatus: string } | null;
  /** The control's requirements in the pack, and how many still wait for the official text. */
  requirements: { total: number; pending: number };
  items: ChecklistItem[];
}

export interface ChecklistDomain {
  frameworkCode: string;
  domainCode: string;
  title: LocalizedText;
  titleStatus: string;
  groupId: string | null;
  ownerId: string | null;
  controls: ChecklistControl[];
  summary: ChecklistSummary;
}

export interface ChecklistFramework {
  code: string;
  name: LocalizedText;
  isStub: boolean;
  summary: ChecklistSummary;
}

export interface Checklist {
  targetLevel: number;
  frameworks: ChecklistFramework[];
  domains: ChecklistDomain[];
  /** Every document type asked for anywhere, in display order. */
  documentTypes: string[];
  summary: ChecklistSummary;
}

export interface ProposedTask {
  controlId: string;
  controlCode: string;
  controlTitle: LocalizedText;
  frameworkCode: string;
  domainCode: string;
  documentTypes: string[];
  groupId: string | null;
  ownerId: string | null;
}
