import { basicAuth, joinUrl, request, zonedStamp, type HttpPolicy } from "./http";

/**
 * ServiceNow Table API client (read-only). Records are read with sysparm_display_value=all, so
 * every field arrives as { value, display_value }: values for codes and dates (UTC), display
 * values for names (assignment group, category label).
 */

export type ServiceNowAuth = { type: "basic"; username: string; password: string } | { type: "bearer"; token: string };

export interface ServiceNowConfig {
  baseUrl: string;
  auth: ServiceNowAuth;
  table?: string;
  pageSize?: number;
  /** Time zone of the integration user in ServiceNow (query dates are read in it). */
  timeZone?: string;
  policy: HttpPolicy;
}

export interface SnField {
  value: string;
  display_value: string;
  link?: string;
}
export type ServiceNowRecord = Record<string, SnField>;

export const SERVICENOW_INCIDENT_FIELDS = [
  "sys_id",
  "number",
  "short_description",
  "description",
  "category",
  "impact",
  "urgency",
  "state",
  "opened_at",
  "resolved_at",
  "closed_at",
  "close_code",
  "close_notes",
  "assignment_group",
  "sys_updated_on",
] as const;

/** Re-read this much before the last run's start, so clock skew can't drop a record. */
export const SYNC_OVERLAP_MS = 5 * 60_000;

export class ServiceNowClient {
  constructor(private readonly cfg: ServiceNowConfig) {}

  private get table(): string {
    return this.cfg.table ?? "incident";
  }

  private headers(): Record<string, string> {
    const a = this.cfg.auth;
    return { authorization: a.type === "basic" ? basicAuth(a.username, a.password) : `Bearer ${a.token}` };
  }

  private url(params: Record<string, string>): string {
    return `${joinUrl(this.cfg.baseUrl, `api/now/table/${encodeURIComponent(this.table)}`)}?${new URLSearchParams(params)}`;
  }

  /** Reads one record to prove the URL, credentials and table access; returns the record count. */
  async test(): Promise<{ total: number | null }> {
    const res = await request<{ result: unknown[] }>(
      this.url({ sysparm_limit: "1", sysparm_fields: "sys_id" }),
      { headers: this.headers(), retries: 0 },
      this.cfg.policy,
    );
    const total = Number(res.headers.get("x-total-count"));
    return { total: Number.isFinite(total) ? total : null };
  }

  /** The encoded query for records updated since an instant, oldest first. */
  query(since: Date | null): string {
    const order = "ORDERBYsys_updated_on";
    if (!since) return order;
    const from = zonedStamp(new Date(since.getTime() - SYNC_OVERLAP_MS), this.cfg.timeZone ?? "UTC", "servicenow");
    return `sys_updated_on>=${from}^${order}`;
  }

  /** Every record updated since `since` (all records when null), a page at a time. */
  async *changedSince(since: Date | null, fields: readonly string[] = SERVICENOW_INCIDENT_FIELDS): AsyncIterable<ServiceNowRecord> {
    const limit = this.cfg.pageSize ?? 200;
    for (let offset = 0; ; offset += limit) {
      const res = await request<{ result?: ServiceNowRecord[] }>(
        this.url({
          sysparm_query: this.query(since),
          sysparm_display_value: "all",
          sysparm_exclude_reference_link: "true",
          sysparm_fields: fields.join(","),
          sysparm_limit: String(limit),
          sysparm_offset: String(offset),
        }),
        { headers: this.headers() },
        this.cfg.policy,
      );
      const page = Array.isArray(res.body?.result) ? res.body.result : [];
      for (const record of page) yield record;
      if (page.length < limit) return;
    }
  }

  /** Link to a record in the ServiceNow UI. */
  recordUrl(sysId: string): string {
    return joinUrl(this.cfg.baseUrl, `nav_to.do?uri=${encodeURIComponent(`${this.table}.do?sys_id=${sysId}`)}`);
  }
}

/** The value of a field read with display_value=all (also accepts a plain string). */
export function snValue(record: ServiceNowRecord, field: string): string {
  const f = record[field] as SnField | string | undefined;
  if (f == null) return "";
  return typeof f === "string" ? f : (f.value ?? "");
}

export function snDisplay(record: ServiceNowRecord, field: string): string {
  const f = record[field] as SnField | string | undefined;
  if (f == null) return "";
  return typeof f === "string" ? f : (f.display_value ?? f.value ?? "");
}

/** ServiceNow's "YYYY-MM-DD HH:mm:ss" values are UTC. */
export function snDate(value: string): Date | null {
  if (!value) return null;
  const d = new Date(`${value.replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}
