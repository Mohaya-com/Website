import { supabase } from "@/services/supabase";

export type VisitKind = "delivery" | "visitor" | "maintenance";

export interface InsideVisit {
  id: string;
  kind: VisitKind;
  visitor_name: string;
  villa_number: string;
  checked_in_at: string;
  confirmed: "received" | "not_mine" | null;
  warning: number;
  escalation: number;
}

export interface GuardDashboard {
  inside: InsideVisit[];
  expected_today: number;
  open_alerts: { id: string; kind: string; villa_number: string | null; created_at: string }[];
}

export async function fetchGuardDashboard(compoundId: string): Promise<GuardDashboard> {
  const { data, error } = await supabase().rpc("guard_dashboard", { p_compound: compoundId });
  if (error) throw error;
  return data as GuardDashboard;
}

export async function checkOutVisit(visitId: string): Promise<{ duration_minutes: number; missing_confirmation: boolean }> {
  const { data, error } = await supabase().rpc("check_out_visit", { p_visit_id: visitId });
  if (error) throw new Error(error.hint || error.message);
  return data as { duration_minutes: number; missing_confirmation: boolean };
}

export async function updateAlert(alertId: string, status: "acknowledged" | "resolved") {
  const { error } = await supabase().rpc("update_alert", { p_alert_id: alertId, p_status: status });
  if (error) throw new Error(error.hint || error.message);
}
