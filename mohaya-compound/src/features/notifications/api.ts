import { supabase } from "@/services/supabase";

export type NotificationEvent =
  | "delivery_entered" | "delivery_received" | "delivery_rejected" | "delivery_exited"
  | "invitation_created" | "invitation_approval_requested" | "visitor_arrived" | "visitor_exited"
  | "visit_overdue"
  | "maintenance_created" | "maintenance_accepted" | "maintenance_scheduled" | "maintenance_completed" | "maintenance_updated"
  | "registration_submitted" | "registration_approved" | "registration_rejected";

export interface AppNotification {
  id: string;
  event: NotificationEvent;
  params: Record<string, string | number | null>;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationPage { items: AppNotification[]; unread: number }

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.hint || error.message || "UNKNOWN");
  return data as T;
}

export const fetchNotifications = (before?: string) => rpc<NotificationPage>("my_notifications", { p_limit: 30, p_before: before ?? null });
export const fetchUnreadCount = () => rpc<number>("unread_notification_count");
export const markRead = (ids?: string[]) => rpc<number>("mark_notifications_read", { p_ids: ids ?? null });

/** Live updates for the signed-in user's own notifications (RLS limits rows to the recipient). */
export function subscribeToNotifications(userId: string, onInsert: () => void) {
  const channel = supabase()
    .channel(`notifications:${userId}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `recipient_id=eq.${userId}` }, onInsert)
    .subscribe();
  return () => { void supabase().removeChannel(channel); };
}
