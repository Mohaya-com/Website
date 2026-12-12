import { supabase } from "@/services/supabase";

export interface AdminDashboard {
  total_villas: number;
  registered_villas: number;
  active_residents: number;
  pending_registrations: number;
  visitors_today: number;
  deliveries_today: number;
  inside_now: number;
  overdue_now: number;
  avg_delivery_minutes: number | null;
  open_maintenance: number;
  completed_maintenance: number;
  urgent_maintenance: number;
  satisfaction: number | null;
  open_alerts: number;
  pending_list: { id: string; full_name: string; villa_number: string; mobile: string; submitted_at: string }[];
}

export async function fetchAdminDashboard(compoundId: string): Promise<AdminDashboard> {
  const { data, error } = await supabase().rpc("admin_dashboard", { p_compound: compoundId });
  if (error) throw error;
  return data as AdminDashboard;
}

export async function reviewRegistration(requestId: string, approve: boolean, note?: string) {
  const { error } = await supabase().rpc("review_registration", { p_request_id: requestId, p_approve: approve, p_note: note ?? null });
  if (error) throw new Error(error.hint || error.message);
}
