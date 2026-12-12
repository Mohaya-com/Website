import { callFunction, supabase } from "@/services/supabase";

/** Admin management: villas, residents, registrations, staff accounts and settings. */
export class ManagementError extends Error {}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new ManagementError(error.hint || error.message || "UNKNOWN");
  return data as T;
}

export interface Page<T> { total: number; items: T[] }

// ---------------------------------------------------------------------------
// Villas
// ---------------------------------------------------------------------------
export type VillaFilter = "all" | "occupied" | "vacant" | "pending" | "inactive";
export interface VillaRow {
  id: string; number: string; is_active: boolean;
  resident_name: string | null; resident_status: "active" | "suspended" | null;
  pending_request: boolean; visits_30d: number;
}
export interface VillaPage extends Page<VillaRow> {
  counts: Record<Exclude<VillaFilter, "all">, number> & { all: number };
}

export const fetchVillas = (compoundId: string, filter: VillaFilter, search: string, limit: number, offset: number) =>
  rpc<VillaPage>("admin_villas", { p_compound: compoundId, p_filter: filter === "all" ? null : filter, p_search: search || null, p_limit: limit, p_offset: offset });
export const addVillas = (compoundId: string, numbers: string[]) =>
  rpc<{ added: number; skipped: string[] }>("add_villas", { p_compound: compoundId, p_numbers: numbers });
export const setVillaActive = (villaId: string, active: boolean) =>
  rpc<void>("set_villa_active", { p_villa_id: villaId, p_active: active });

// ---------------------------------------------------------------------------
// Residents
// ---------------------------------------------------------------------------
export type ResidentFilter = "all" | "active" | "suspended";
export interface ResidentRow {
  profile_id: string; full_name: string; villa_number: string; mobile: string | null;
  id_last4: string | null; status: "active" | "suspended"; status_reason: string | null; since: string;
}
export const fetchResidents = (compoundId: string, filter: ResidentFilter, search: string, limit: number, offset: number) =>
  rpc<Page<ResidentRow>>("admin_residents", { p_compound: compoundId, p_status: filter === "all" ? null : filter, p_search: search || null, p_limit: limit, p_offset: offset });
export const setAccountStatus = (profileId: string, status: "active" | "suspended", reason?: string) =>
  rpc<void>("set_account_status", { p_profile_id: profileId, p_status: status, p_reason: reason || null });

// ---------------------------------------------------------------------------
// Registration approval center
// ---------------------------------------------------------------------------
export type RegistrationStatus = "pending" | "approved" | "rejected";
export interface RegistrationRow {
  id: string; full_name: string; villa_number: string; mobile: string; id_last4: string | null;
  submitted_at: string; status: RegistrationStatus; reviewed_at: string | null;
  reviewer_name: string | null; review_note: string | null; villa_taken: boolean;
}
export const fetchRegistrations = (compoundId: string, status: RegistrationStatus, limit: number, offset: number) =>
  rpc<Page<RegistrationRow> & { pending: number }>("admin_registrations", { p_compound: compoundId, p_status: status, p_limit: limit, p_offset: offset });
export const reviewRegistration = (requestId: string, approve: boolean, note?: string) =>
  rpc<void>("review_registration", { p_request_id: requestId, p_approve: approve, p_note: note || null });

// ---------------------------------------------------------------------------
// Staff accounts (guards and admins)
// ---------------------------------------------------------------------------
export type StaffRole = "SECURITY_GUARD" | "ADMIN";
export interface StaffRow {
  profile_id: string; full_name: string; username: string | null; employee_id: string | null;
  mobile: string | null; role: StaffRole; status: "active" | "suspended"; created_at: string; is_self: boolean;
}
export const fetchStaff = (compoundId: string) => rpc<StaffRow[]>("admin_staff", { p_compound: compoundId });

export interface NewStaff {
  role: StaffRole; fullName: string; username: string; employeeId: string; mobile: string; password: string;
}
/** Account creation runs in an Edge Function (the service key never reaches the browser). */
export async function createStaff(compoundId: string, input: NewStaff): Promise<string> {
  const { data } = await supabase().auth.getSession();
  const res = await callFunction<{ id?: string; error?: string }>("admin-create-staff", { compoundId, ...input }, data.session?.access_token);
  if (res.status !== 201 || !res.data.id) throw new ManagementError(res.data.error ?? "UNKNOWN");
  return res.data.id;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export interface Thresholds { warning: number; escalation: number }
export interface Settings {
  "visit.thresholds": { delivery: Thresholds; visitor: Thresholds; maintenance: Thresholds };
  "invitation.max_validity_hours": number;
  "delivery.optional_fields": { company: boolean; nationality: boolean; vehicle: boolean; mobile: boolean };
  "retention.days": { visits: number; identity_after_last_visit: number; notifications: number };
  "identity.capture_enabled": boolean;
  "security.require_admin_mfa": boolean;
}
export type EditableSettingKey = "visit.thresholds" | "invitation.max_validity_hours" | "delivery.optional_fields" | "retention.days";

export const fetchSettings = (compoundId: string) => rpc<Settings>("admin_settings", { p_compound: compoundId });
export const updateSetting = <K extends EditableSettingKey>(compoundId: string, key: K, value: Settings[K]) =>
  rpc<void>("update_setting", { p_compound: compoundId, p_key: key, p_value: value });
