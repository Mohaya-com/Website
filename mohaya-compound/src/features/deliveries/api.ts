import { callFunction, supabase } from "@/services/supabase";

export interface WorkerMatch {
  id: string;
  full_name: string;
  id_last4: string | null;
  id_expiry: string | null;
  last_visit_at: string | null;
  last_villa: string | null;
  inside: boolean;
}

export interface CheckInResult {
  visit_id: string;
  villa_number: string;
  checked_in_at: string;
  residents_notified: number;
}

export interface VillaOption { number: string; has_resident: boolean }

export class DeliveryError extends Error {}

function rpcError(error: { hint?: string | null; message?: string }) {
  return new DeliveryError(error.hint || error.message || "UNKNOWN");
}

/** Name search (empty query = recently seen workers). Identity numbers are never sent here. */
export async function searchDeliveryWorkers(compoundId: string, query: string): Promise<WorkerMatch[]> {
  const { data, error } = await supabase().rpc("search_delivery_workers", { p_compound: compoundId, p_query: query });
  if (error) throw rpcError(error);
  return (data as WorkerMatch[]) ?? [];
}

export async function fetchVillaDirectory(compoundId: string): Promise<VillaOption[]> {
  const { data, error } = await supabase().rpc("villa_directory", { p_compound: compoundId });
  if (error) throw rpcError(error);
  return (data as VillaOption[]) ?? [];
}

export async function fetchIdentityCaptureEnabled(compoundId: string): Promise<boolean> {
  const { data } = await supabase().from("system_settings").select("value").eq("compound_id", compoundId).eq("key", "identity.capture_enabled").maybeSingle();
  return data?.value === true;
}

async function token() {
  const { data } = await supabase().auth.getSession();
  return data.session?.access_token;
}

/** Identity lookup goes through an Edge Function: the HMAC key never leaves the server. */
export async function lookupWorkerByIdentity(compoundId: string, nationalId: string): Promise<WorkerMatch | null> {
  const res = await callFunction<{ worker?: WorkerMatch | null; error?: string }>(
    "delivery-worker", { action: "lookup", compoundId, nationalId }, await token());
  if (res.status !== 200) throw new DeliveryError(res.data.error ?? "UNKNOWN");
  return res.data.worker ?? null;
}

export async function registerDeliveryWorker(compoundId: string, input: { fullName: string; nationalId?: string; idExpiry?: string; mobile?: string }): Promise<WorkerMatch> {
  const res = await callFunction<{ worker?: WorkerMatch; error?: string }>(
    "delivery-worker", { action: "create", compoundId, ...input }, await token());
  if (res.status !== 201 || !res.data.worker) throw new DeliveryError(res.data.error ?? "UNKNOWN");
  return res.data.worker;
}

export async function checkInDelivery(compoundId: string, workerId: string, villaNumber: string, clientRequestId: string): Promise<CheckInResult> {
  const { data, error } = await supabase().rpc("check_in_delivery", {
    p_compound: compoundId, p_visitor_profile_id: workerId, p_villa_number: villaNumber, p_client_request_id: clientRequestId,
  });
  if (error) throw rpcError(error);
  return data as CheckInResult;
}

export interface ResidentDeliveryRow {
  id: string;
  visitor_name: string;
  checked_in_at: string;
  checked_out_at: string | null;
  duration_minutes: number | null;
  response: "received" | "not_mine" | null;
  missing_confirmation: boolean;
}

export async function fetchResidentDeliveries(): Promise<ResidentDeliveryRow[]> {
  const { data, error } = await supabase().rpc("resident_deliveries", { p_limit: 50 });
  if (error) throw rpcError(error);
  return (data as ResidentDeliveryRow[]) ?? [];
}
