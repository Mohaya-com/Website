import { supabase } from "@/services/supabase";

export type InvitationStatus = "pending_approval" | "active" | "used" | "cancelled" | "expired" | "declined";

export interface Invitation {
  id: string;
  visitor_name: string;
  visitor_mobile: string | null;
  valid_from: string;
  valid_until: string;
  status: InvitationStatus;
  origin: "resident" | "guard_request";
  used_at: string | null;
}

export interface MyInvitations { upcoming: Invitation[]; past: Invitation[]; requests: Invitation[] }

export interface PassView {
  compound_name_ar: string;
  compound_name_en: string;
  maps_url: string | null;
  visitor_name: string;
  villa_number: string;
  valid_from: string;
  valid_until: string;
  status: InvitationStatus;
}

export type PassCheck = "valid" | "expired" | "used" | "cancelled" | "not_yet" | "not_found" | "pending_approval" | "declined";

export interface ValidatedPass {
  result: PassCheck;
  invitation: { id: string; visitor_name: string; villa_number: string; valid_from: string; valid_until: string } | null;
}

export interface GateRequest { id: string; visitor_name: string; villa_number: string; status: InvitationStatus; created_at: string }

export class VisitorError extends Error {}
const rpcError = (e: { hint?: string | null; message?: string }) => new VisitorError(e.hint || e.message || "UNKNOWN");

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw rpcError(error);
  return data as T;
}

/** Pass links carry only an opaque random token; QR codes encode this link. */
export const passUrl = (token: string) => `${window.location.origin}/pass/${token}`;

/** Accepts a scanned/pasted pass link or a bare token. */
export function extractToken(input: string): string | null {
  const m = /(?:\/pass\/)?([A-Za-z0-9_-]{32,64})\s*$/.exec(input.trim());
  return m ? m[1]! : null;
}

// Resident
export const fetchMyInvitations = () => rpc<MyInvitations>("my_invitations");
export const createInvitation = (a: { visitorName: string; mobile: string; validFrom: string; hours: number; clientRequestId: string }) =>
  rpc<{ id: string; token: string }>("create_invitation", {
    p_visitor_name: a.visitorName, p_visitor_mobile: a.mobile, p_valid_from: a.validFrom, p_hours: a.hours, p_client_request_id: a.clientRequestId,
  });
export const invitationToken = (id: string) => rpc<string>("invitation_token", { p_invitation_id: id });
export const cancelInvitation = (id: string) => rpc<void>("cancel_invitation", { p_invitation_id: id });
export const decideGateRequest = (id: string, approve: boolean) => rpc<void>("decide_gate_request", { p_invitation_id: id, p_approve: approve });

// Public (no login)
export const fetchPass = (token: string) => rpc<PassView | null>("get_pass", { p_token: token });

// Guard
export const validatePass = (compoundId: string, token: string) => rpc<ValidatedPass>("validate_pass", { p_compound: compoundId, p_token: token });
export const checkInWithPass = (compoundId: string, token: string, clientRequestId: string) =>
  rpc<{ visit_id: string; visitor_name: string; villa_number: string; checked_in_at: string }>("check_in_visitor", {
    p_compound: compoundId, p_token: token, p_client_request_id: clientRequestId,
  });
export const requestGateApproval = (compoundId: string, villaNumber: string, visitorName: string) =>
  rpc<{ id: string }>("request_gate_approval", { p_compound: compoundId, p_villa_number: villaNumber, p_visitor_name: visitorName });
export const fetchGateRequests = (compoundId: string) => rpc<GateRequest[]>("gate_requests", { p_compound: compoundId });
export const admitGateRequest = (compoundId: string, id: string, clientRequestId: string) =>
  rpc<{ visit_id: string; visitor_name: string; villa_number: string; checked_in_at: string }>("admit_gate_request", {
    p_compound: compoundId, p_invitation_id: id, p_client_request_id: clientRequestId,
  });

export interface VillaContact { villa_number: string; residents: { full_name: string; mobile: string | null; is_primary: boolean }[] }
/** Guard only; every lookup is audited server-side. */
export const fetchVillaContact = (compoundId: string, villa: string) =>
  rpc<VillaContact>("guard_villa_contact", { p_compound: compoundId, p_villa: villa });
