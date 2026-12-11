import { supabase } from "@/services/supabase";
import type { DateRange } from "@/lib/date-range";

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.hint || error.message || "UNKNOWN");
  return data as T;
}

export type VisitKind = "visitor" | "delivery" | "maintenance";

export interface Report {
  from: string;
  to: string;
  kpis: {
    visitors: number; deliveries: number; technicians: number; overdue: number;
    avg_delivery_minutes: number | null; avg_visit_minutes: number | null; deliveries_not_confirmed: number;
    alerts: number; alerts_open: number;
    maintenance_created: number; maintenance_completed: number; maintenance_urgent: number;
    avg_resolution_hours: number | null; satisfaction: number | null; ratings: number;
  };
  daily: { day: string; visitor: number; delivery: number; maintenance: number }[];
  hourly: number[];
  maintenance_by_category: { category: string; count: number }[];
  maintenance_by_status: Record<string, number>;
  alerts_by_kind: Record<string, number>;
  top_villas: { villa: string; count: number }[];
}

export interface VisitRow {
  id: string; kind: VisitKind; visitor_name: string; villa_number: string; status: "inside" | "exited";
  checked_in_at: string; checked_out_at: string | null; minutes: number; overdue: boolean;
  guard_name: string | null; response: "received" | "not_mine" | null;
}
export interface Page<T> { total: number; items: T[] }

export type VisitFilter = "inside" | "exited" | "overdue" | "unconfirmed";

export interface AlertRow {
  id: string; kind: string; status: "open" | "acknowledged" | "resolved"; created_at: string; resolved_at: string | null;
  villa_number: string | null; visitor_name: string | null; visit_kind: VisitKind | null; checked_in_at: string | null;
  resolved_by_name: string | null;
}
export interface AuditRow { seq: number; action: string; entity_type: string; entity_id: string | null; details: Record<string, unknown>; created_at: string; actor_name: string | null }

export const fetchReport = (c: string, r: DateRange) => rpc<Report>("admin_report", { p_compound: c, p_from: r.from, p_to: r.to });

export const fetchVisits = (c: string, r: DateRange, o: { kinds?: VisitKind[] | null; filter?: VisitFilter | null; search?: string; limit: number; offset: number }) =>
  rpc<Page<VisitRow>>("admin_visits", {
    p_compound: c, p_from: r.from, p_to: r.to, p_kinds: o.kinds ?? null, p_filter: o.filter ?? null,
    p_search: o.search?.trim() || null, p_limit: o.limit, p_offset: o.offset,
  });

export const fetchAlerts = (c: string, r: DateRange, status: AlertRow["status"] | null, limit: number, offset: number) =>
  rpc<Page<AlertRow> & { open: number }>("admin_alerts", { p_compound: c, p_from: r.from, p_to: r.to, p_status: status, p_limit: limit, p_offset: offset });

export const updateAlert = (id: string, status: "acknowledged" | "resolved") => rpc<void>("update_alert", { p_alert_id: id, p_status: status });

export const fetchAudit = (c: string, r: DateRange, area: string | null, limit: number, offset: number) =>
  rpc<Page<AuditRow>>("admin_audit", { p_compound: c, p_from: r.from, p_to: r.to, p_area: area, p_limit: limit, p_offset: offset });

export const fetchAuditIntegrity = (c: string) => rpc<{ broken_at: number | null; entries: number; checked_at: string }>("admin_audit_integrity", { p_compound: c });

export type Dataset = "visits" | "maintenance" | "alerts" | "audit";
export const exportRows = (c: string, dataset: Dataset, r: DateRange, filters: Record<string, string> = {}) =>
  rpc<{ rows: Record<string, unknown>[]; truncated: boolean }>("admin_export", { p_compound: c, p_dataset: dataset, p_from: r.from, p_to: r.to, p_filters: filters });
