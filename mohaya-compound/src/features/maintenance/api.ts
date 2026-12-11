import { supabase } from "@/services/supabase";

export type MaintenanceStatus =
  | "submitted" | "accepted" | "assigned" | "scheduled" | "in_progress" | "completed"
  | "resident_confirmed" | "closed" | "cancelled" | "reopened" | "on_hold";
export type Priority = "normal" | "urgent";
export const CATEGORY_CODES = ["plumbing", "carpentry", "electrical", "tiling", "air_conditioning", "gardening", "other"] as const;
export type CategoryCode = (typeof CATEGORY_CODES)[number];

/** Main path shown as a progress line; the other statuses are shown as a badge. */
export const MAIN_FLOW: MaintenanceStatus[] = ["submitted", "accepted", "assigned", "scheduled", "in_progress", "completed", "resident_confirmed", "closed"];

export interface MaintenanceSummary {
  id: string;
  reference: string;
  category: CategoryCode;
  description: string;
  priority: Priority;
  status: MaintenanceStatus;
  villa_number: string;
  created_at: string;
  updated_at: string;
  scheduled_at: string | null;
  overdue: boolean;
}

export interface HistoryEntry { id: string; from_status: MaintenanceStatus | null; to_status: MaintenanceStatus; note: string | null; is_internal: boolean; actor_name: string | null; created_at: string }
export interface Attachment { id: string; path: string; url: string | null; mime_type: string }

export interface MaintenanceDetail extends MaintenanceSummary {
  preferred_at: string | null;
  contact_name: string;
  contact_mobile: string | null;
  rating: number | null;
  rating_comment: string | null;
  technician: { id: string; full_name: string; mobile: string | null; is_external: boolean } | null;
  pass_issued: boolean;
  pass_token: string | null;
  history: HistoryEntry[];
  attachments: Attachment[];
  allowed: MaintenanceStatus[];
}

export interface Technician { id: string; full_name: string; mobile: string | null; category: CategoryCode | null; is_external: boolean; is_active: boolean; open_jobs: number }

export class MaintenanceError extends Error {}
async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new MaintenanceError(error.hint || error.message || "UNKNOWN");
  return data as T;
}

// Resident
export const fetchMyRequests = () => rpc<MaintenanceSummary[]>("my_maintenance_requests");
export const createRequest = (a: { category: CategoryCode; description: string; priority: Priority; preferredAt: string | null; clientRequestId: string }) =>
  rpc<{ id: string; reference: string }>("create_maintenance_request", {
    p_category: a.category, p_description: a.description, p_priority: a.priority, p_preferred_at: a.preferredAt, p_client_request_id: a.clientRequestId,
  });
/** Loads a request; photo paths are turned into short-lived signed URLs (the bucket is private). */
export async function fetchRequest(id: string): Promise<MaintenanceDetail> {
  const r = await rpc<MaintenanceDetail>("maintenance_request_detail", { p_id: id });
  if (r.attachments.length) {
    const { data } = await supabase().storage.from("maintenance").createSignedUrls(r.attachments.map((a) => a.path), 600);
    r.attachments = r.attachments.map((a, i) => ({ ...a, url: data?.[i]?.signedUrl ?? null }));
  }
  return r;
}
export const residentAction = (id: string, action: "confirm" | "reopen" | "cancel", note?: string) =>
  rpc<void>("resident_maintenance_action", { p_id: id, p_action: action, p_note: note ?? null });
export const rateRequest = (id: string, rating: number, comment?: string) =>
  rpc<void>("rate_maintenance", { p_id: id, p_rating: rating, p_comment: comment ?? null });

/** Photos go to a private Storage bucket; only the path is registered on the request. */
export async function uploadPhoto(compoundId: string, requestId: string, file: File) {
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${compoundId}/${requestId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase().storage.from("maintenance").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new MaintenanceError("UPLOAD_FAILED");
  await rpc<void>("add_maintenance_attachment", { p_request_id: requestId, p_path: path, p_mime: file.type, p_size: file.size });
}

// Admin
export const fetchAdminRequests = (compoundId: string, filter: string) =>
  rpc<MaintenanceSummary[]>("admin_maintenance_list", { p_compound: compoundId, p_filter: filter });
export const updateStatus = (id: string, to: MaintenanceStatus, note?: string, internal = false) =>
  rpc<void>("update_maintenance_status", { p_id: id, p_to: to, p_note: note ?? null, p_internal: internal });
export const addNote = (id: string, note: string, internal: boolean) =>
  rpc<void>("add_maintenance_note", { p_id: id, p_note: note, p_internal: internal });
export const assignTechnician = (id: string, technicianId: string, scheduledAt: string | null, issuePass: boolean) =>
  rpc<{ pass_token: string | null }>("assign_maintenance", { p_id: id, p_technician_id: technicianId, p_scheduled_at: scheduledAt, p_issue_pass: issuePass });
export const fetchTechnicians = (compoundId: string) => rpc<Technician[]>("list_technicians", { p_compound: compoundId });
export const saveTechnician = (compoundId: string, t: { id?: string; fullName: string; mobile: string | null; category: CategoryCode | null; isExternal: boolean; isActive: boolean }) =>
  rpc<{ id: string }>("save_technician", {
    p_compound: compoundId, p_id: t.id ?? null, p_full_name: t.fullName, p_mobile: t.mobile, p_category: t.category,
    p_is_external: t.isExternal, p_is_active: t.isActive,
  });
