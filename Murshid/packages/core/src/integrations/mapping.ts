import { adfToText, jiraText, snDate, snDisplay, snValue, type JiraIssue, type ServiceNowRecord } from "@murshid/integrations";
import type { IncidentStatus } from "@murshid/shared";
import type { ExternalIncident, RecordFailure } from "../itsm";
import type { IncidentMapping, JiraSettings } from "./settings";

/**
 * Turns a ServiceNow record or a Jira issue into Murshid's incident shape, using the
 * connection's mapping. A value the mapping doesn't know becomes a RecordFailure naming the value,
 * so the admin can add it; nothing is guessed.
 */

const key = (v: string) => v.trim().toLowerCase();

function pick<T>(map: Record<string, T>, ...values: string[]): T | undefined {
  for (const v of values) {
    if (!v) continue;
    const hit = map[key(v)];
    if (hit !== undefined) return hit;
  }
  return undefined;
}

const OPEN: readonly IncidentStatus[] = ["new", "assigned", "in_progress", "on_hold"];

/** Makes the dates agree with the status (a reopened record has no resolution date, and so on). */
function settleDates(
  status: IncidentStatus,
  dates: { opened: Date; resolved: Date | null; closed: Date | null; updated: Date | null },
): { resolvedAt: Date | null; closedAt: Date | null } {
  const fallback = dates.updated ?? dates.opened;
  if (OPEN.includes(status)) return { resolvedAt: null, closedAt: null };
  if (status === "cancelled") return { resolvedAt: null, closedAt: dates.closed ?? fallback };
  const resolvedAt = dates.resolved ?? dates.closed ?? fallback;
  return { resolvedAt, closedAt: status === "closed" ? (dates.closed ?? resolvedAt) : null };
}

export class MappingError extends Error {}

export function serviceNowToIncident(record: ServiceNowRecord, mapping: IncidentMapping, url: string | null): ExternalIncident | RecordFailure {
  const externalId = snValue(record, "sys_id");
  const number = snValue(record, "number");
  try {
    if (!externalId) throw new MappingError("The record has no sys_id");
    const stateValue = snValue(record, "state");
    const status = pick(mapping.status, stateValue, snDisplay(record, "state"));
    if (!status) throw new MappingError(`State "${snDisplay(record, "state") || stateValue}" is not in the status mapping`);
    const opened = snDate(snValue(record, "opened_at"));
    if (!opened) throw new MappingError("The record has no opened_at date");
    const dates = settleDates(status, {
      opened,
      resolved: snDate(snValue(record, "resolved_at")),
      closed: snDate(snValue(record, "closed_at")),
      updated: snDate(snValue(record, "sys_updated_on")),
    });
    const resolved = status === "resolved" || status === "closed";
    const group = snDisplay(record, "assignment_group");
    return {
      externalId,
      externalKey: number || null,
      url,
      title: (snDisplay(record, "short_description") || number || externalId).slice(0, 300),
      description: snDisplay(record, "description").slice(0, 8000) || null,
      category: pick(mapping.category, snValue(record, "category"), snDisplay(record, "category")) ?? mapping.defaultCategory,
      impact: pick(mapping.impact, snValue(record, "impact"), snDisplay(record, "impact")) ?? mapping.defaultImpact,
      urgency: pick(mapping.urgency, snValue(record, "urgency"), snDisplay(record, "urgency")) ?? mapping.defaultUrgency,
      status,
      openedAt: opened,
      ...dates,
      resolutionCode: resolved ? (pick(mapping.resolution, snValue(record, "close_code"), snDisplay(record, "close_code")) ?? null) : null,
      resolutionNotes: resolved ? snDisplay(record, "close_notes").slice(0, 4000) || null : null,
      groupCode: group ? (pick(mapping.group, group, snValue(record, "assignment_group")) ?? null) : null,
    };
  } catch (error) {
    return { externalId: number || externalId || "?", error: error instanceof Error ? error.message : String(error) };
  }
}

function jiraDate(value: unknown): Date | null {
  if (typeof value !== "string" || !value) return null;
  // Jira writes offsets as +0300; Date wants +03:00.
  const d = new Date(value.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function jiraFields(settings: Pick<JiraSettings, "impactField" | "urgencyField" | "groupField" | "categoryField">): string[] {
  return [
    "summary",
    "description",
    "status",
    "priority",
    "created",
    "updated",
    "resolutiondate",
    "resolution",
    settings.impactField,
    settings.urgencyField,
    settings.groupField,
    settings.categoryField,
  ].filter(Boolean);
}

export function jiraToIncident(issue: JiraIssue, settings: JiraSettings, url: string | null): ExternalIncident | RecordFailure {
  const f = issue.fields ?? {};
  const mapping = settings.mapping;
  try {
    const statusName = jiraText(f.status);
    const status = pick(mapping.status, statusName);
    if (!status) throw new MappingError(`Status "${statusName}" is not in the status mapping`);
    const opened = jiraDate(f.created);
    if (!opened) throw new MappingError("The issue has no created date");
    const resolutionDate = jiraDate(f.resolutiondate);
    const dates = settleDates(status, { opened, resolved: resolutionDate, closed: resolutionDate, updated: jiraDate(f.updated) });
    const resolved = status === "resolved" || status === "closed";
    const group = settings.groupField ? jiraText(f[settings.groupField]) : "";
    const category = settings.categoryField ? jiraText(f[settings.categoryField]) : "";
    return {
      externalId: issue.id,
      externalKey: issue.key,
      url,
      title: (jiraText(f.summary) || issue.key).slice(0, 300),
      description: adfToText(f.description).trim().slice(0, 8000) || null,
      category: (category && pick(mapping.category, category)) || mapping.defaultCategory,
      impact: pick(mapping.impact, jiraText(f[settings.impactField])) ?? mapping.defaultImpact,
      urgency: pick(mapping.urgency, jiraText(f[settings.urgencyField])) ?? mapping.defaultUrgency,
      status,
      openedAt: opened,
      ...dates,
      resolutionCode: resolved ? (pick(mapping.resolution, jiraText(f.resolution)) ?? null) : null,
      resolutionNotes: null,
      groupCode: group ? (pick(mapping.group, group) ?? null) : null,
    };
  } catch (error) {
    return { externalId: issue.key || issue.id || "?", error: error instanceof Error ? error.message : String(error) };
  }
}
