import { supabase } from "@/services/supabase";

export interface ResidentDashboard {
  active_deliveries: { id: string; visitor_name: string; checked_in_at: string; response: "received" | "not_mine" | null }[];
  expected_visitors: number;
  visitors_inside: number;
  open_maintenance: number;
  unread_notifications: number;
}

export async function fetchResidentDashboard(): Promise<ResidentDashboard> {
  const { data, error } = await supabase().rpc("resident_dashboard");
  if (error) throw error;
  return data as ResidentDashboard;
}

export async function respondToDelivery(visitId: string, response: "received" | "not_mine") {
  const { error } = await supabase().rpc("respond_to_delivery", { p_visit_id: visitId, p_response: response });
  if (error) throw new Error(error.hint || error.message);
}
