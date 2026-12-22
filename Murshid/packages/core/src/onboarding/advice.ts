import { documentTypeLabel, summarizeChecklist, type ChecklistSummary, type LocalizedText } from "@murshid/shared";
import type {
  Checklist,
  ChecklistControl,
  ChecklistDomain,
  DomainResponsibilityRow,
  FrameworkChoice,
  ProposedTask,
  SetupPeople,
} from "./types";

/**
 * Recommendations for each step of the setup wizard (ADR 0031). They are worked out from what
 * the admin has recorded so far, with fixed rules: no model and no regulatory text. Each one is a
 * message key (`setup.advice.<key>`) and the values it needs; LocalizedText values are picked in
 * the page's language.
 */

export type AdviceTone = "info" | "warning" | "success";

export const ADVICE_KEYS = [
  "frameworksStartReady",
  "frameworksStubs",
  "frameworksOnlyStubs",
  "frameworksVersions",
  "frameworksOnlyObliged",
  "teamsNoDomains",
  "teamsNoTeams",
  "teamsMissingOwners",
  "teamsMissingTeams",
  "teamsOwnerConcentrated",
  "teamsAllSet",
  "teamsSeparation",
  "documentsTopType",
  "documentsWeakestDomain",
  "documentsNameFiles",
  "documentsOneFilePerType",
  "documentsAllHeld",
  "gapsMissing",
  "gapsUnderReview",
  "gapsDrafts",
  "gapsWeakestDomain",
  "gapsStubs",
  "gapsNone",
  "manualLinkNotCopy",
  "manualExemptReason",
  "manualManyExempt",
  "manualRestToTasks",
  "assignNoOwner",
  "assignNoTeam",
  "assignWaves",
  "assignOneTask",
  "assignNothing",
  "domainNeeds",
  "domainNoOwner",
  "domainTopType",
  "domainReady",
] as const;
export type AdviceKey = (typeof ADVICE_KEYS)[number];

export type AdviceValue = string | number | LocalizedText;

export interface Advice {
  key: AdviceKey;
  tone: AdviceTone;
  values?: Record<string, AdviceValue>;
  /** A wizard page where the admin can act on it. */
  href?: string;
}

/** A share of a whole as a whole percentage (0 when the whole is 0). */
function percentOf(part: number, whole: number): number {
  return whole ? Math.round((part / whole) * 100) : 0;
}

/** The document type missing for the most controls, with that count. */
function topMissingType(controls: readonly ChecklistControl[]): { type: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const c of controls) {
    for (const item of c.items) if (item.state === "missing") counts.set(item.documentType, (counts.get(item.documentType) ?? 0) + 1);
  }
  let best: { type: string; count: number } | null = null;
  for (const [type, count] of counts) if (!best || count > best.count) best = { type, count };
  return best;
}

/** The least ready domain that still asks for something, if any is short of 100 %. */
function weakestDomain(checklist: Checklist): ChecklistDomain | null {
  const open = checklist.domains.filter((d) => d.summary.required > 0 && d.summary.percent < 100);
  return open.reduce<ChecklistDomain | null>((low, d) => (!low || d.summary.percent < low.summary.percent ? d : low), null);
}

function countStates(checklist: Checklist, state: string): number {
  return checklist.domains.reduce((n, d) => n + d.controls.reduce((m, c) => m + c.items.filter((i) => i.state === state).length, 0), 0);
}

// ---------------------------------------------------------------------------------------------

export function frameworksAdvice(choices: readonly FrameworkChoice[]): Advice[] {
  const out: Advice[] = [];
  const ready = choices.filter((c) => !c.isStub);
  const stubs = choices.filter((c) => c.isStub);
  const chosen = choices.filter((c) => c.selected);
  const first = ready.find((c) => !c.selected);
  if (first) out.push({ key: "frameworksStartReady", tone: "info", values: { name: first.name, controls: first.controlCount } });
  if (chosen.length && chosen.every((c) => c.isStub)) out.push({ key: "frameworksOnlyStubs", tone: "warning" });
  if (stubs.length) out.push({ key: "frameworksStubs", tone: "info", values: { count: stubs.length } });
  out.push({ key: "frameworksVersions", tone: "info" });
  out.push({ key: "frameworksOnlyObliged", tone: "info" });
  return out;
}

export function teamsAdvice(rows: readonly DomainResponsibilityRow[], people: SetupPeople): Advice[] {
  if (!rows.length) return [{ key: "teamsNoDomains", tone: "warning", href: "/setup/frameworks" }];
  const out: Advice[] = [];
  const total = rows.length;
  if (!people.groups.length) out.push({ key: "teamsNoTeams", tone: "warning" });
  const noOwner = rows.filter((r) => !r.ownerId).length;
  const noTeam = rows.filter((r) => !r.groupId).length;
  if (noOwner) out.push({ key: "teamsMissingOwners", tone: "warning", values: { count: noOwner, total } });
  if (noTeam && people.groups.length) out.push({ key: "teamsMissingTeams", tone: "info", values: { count: noTeam, total } });
  const owned = new Map<string, number>();
  for (const r of rows) if (r.ownerId) owned.set(r.ownerId, (owned.get(r.ownerId) ?? 0) + 1);
  const [busiest, count] = [...owned.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  if (busiest && total >= 3 && count > total / 2) {
    const name = people.members.find((m) => m.id === busiest)?.name ?? "";
    out.push({ key: "teamsOwnerConcentrated", tone: "warning", values: { name, count, total } });
  }
  if (!noOwner && !noTeam) out.push({ key: "teamsAllSet", tone: "success" });
  out.push({ key: "teamsSeparation", tone: "info" });
  return out;
}

export function documentsAdvice(checklist: Checklist): Advice[] {
  if (!checklist.summary.required) return [];
  if (checklist.summary.percent === 100) return [{ key: "documentsAllHeld", tone: "success", href: "/setup/gaps" }];
  const out: Advice[] = [];
  const top = topMissingType(checklist.domains.flatMap((d) => d.controls));
  if (top) out.push({ key: "documentsTopType", tone: "info", values: { type: documentTypeLabel(top.type), count: top.count } });
  const weak = weakestDomain(checklist);
  if (weak) {
    out.push({
      key: "documentsWeakestDomain",
      tone: "warning",
      values: { domain: weak.domainCode, title: weak.title, percent: weak.summary.percent },
      href: "/setup/documents?mode=domain",
    });
  }
  out.push({ key: "documentsNameFiles", tone: "info" });
  out.push({ key: "documentsOneFilePerType", tone: "info" });
  return out;
}

export function gapsAdvice(checklist: Checklist): Advice[] {
  const out: Advice[] = [];
  const { missing } = checklist.summary;
  if (checklist.summary.required && !missing) out.push({ key: "gapsNone", tone: "success" });
  if (missing) {
    const controls = checklist.domains.reduce((n, d) => n + d.controls.filter((c) => c.items.some((i) => i.state === "missing")).length, 0);
    out.push({ key: "gapsMissing", tone: "warning", values: { missing, controls } });
  }
  const weak = weakestDomain(checklist);
  if (weak) out.push({ key: "gapsWeakestDomain", tone: "info", values: { domain: weak.domainCode, title: weak.title, percent: weak.summary.percent } });
  const review = countStates(checklist, "submitted");
  if (review) out.push({ key: "gapsUnderReview", tone: "info", values: { count: review } });
  const drafts = countStates(checklist, "draft");
  if (drafts) out.push({ key: "gapsDrafts", tone: "info", values: { count: drafts } });
  const stubs = checklist.frameworks.filter((f) => f.isStub || !f.summary.required).length;
  if (stubs) out.push({ key: "gapsStubs", tone: "info", values: { count: stubs } });
  return out;
}

/** The share of «does not apply» above which inspectors tend to ask why. */
export const EXEMPT_WARNING_SHARE = 0.2;

export function manualAdvice(checklist: Checklist): Advice[] {
  const out: Advice[] = [{ key: "manualLinkNotCopy", tone: "info" }, { key: "manualExemptReason", tone: "info" }];
  const { exempt, required, missing } = checklist.summary;
  if (required && exempt / required > EXEMPT_WARNING_SHARE) {
    out.push({ key: "manualManyExempt", tone: "warning", values: { count: exempt, percent: percentOf(exempt, required) } });
  }
  if (missing) out.push({ key: "manualRestToTasks", tone: "info", values: { count: missing }, href: "/setup/assign" });
  return out;
}

export function assignAdvice(proposals: readonly ProposedTask[]): Advice[] {
  if (!proposals.length) return [{ key: "assignNothing", tone: "success" }];
  const out: Advice[] = [];
  const noOwner = proposals.filter((p) => !p.ownerId).length;
  const noTeam = proposals.filter((p) => !p.groupId).length;
  if (noOwner) out.push({ key: "assignNoOwner", tone: "warning", values: { count: noOwner }, href: "/setup/teams" });
  if (noTeam) out.push({ key: "assignNoTeam", tone: "info", values: { count: noTeam }, href: "/setup/teams" });
  out.push({ key: "assignWaves", tone: "info" });
  out.push({ key: "assignOneTask", tone: "info" });
  return out;
}

/** What one domain still needs, for the documents step's domain-by-domain view. */
export function domainAdvice(domain: ChecklistDomain): Advice[] {
  const { required, missing } = domain.summary;
  if (!required) return [];
  if (domain.summary.percent === 100) return [{ key: "domainReady", tone: "success" }];
  const controls = domain.controls.filter((c) => c.items.length).length;
  const out: Advice[] = [{ key: "domainNeeds", tone: "info", values: { required, controls, missing } }];
  const top = topMissingType(domain.controls);
  if (top && top.count > 1) out.push({ key: "domainTopType", tone: "info", values: { type: documentTypeLabel(top.type), count: top.count, controls } });
  if (!domain.ownerId) out.push({ key: "domainNoOwner", tone: "warning", href: "/setup/teams" });
  return out;
}

export interface SubdomainGroup {
  /** Null for the controls that sit directly under the domain. */
  parent: ChecklistControl["parent"];
  controls: ChecklistControl[];
  summary: ChecklistSummary;
}

/**
 * A domain's controls grouped by subdomain (the control they sit under, when the pack nests
 * controls), in the controls' order. A pack without nesting gives one group with no parent.
 */
export function subdomainsOf(domain: ChecklistDomain): SubdomainGroup[] {
  const groups: SubdomainGroup[] = [];
  for (const control of domain.controls) {
    if (!control.items.length) continue;
    const code = control.parent?.code ?? null;
    let group = groups.find((g) => (g.parent?.code ?? null) === code);
    if (!group) {
      group = { parent: control.parent, controls: [], summary: summarizeChecklist([]) };
      groups.push(group);
    }
    group.controls.push(control);
  }
  for (const g of groups) g.summary = summarizeChecklist(g.controls.flatMap((c) => c.items.map((i) => i.state)));
  return groups;
}
