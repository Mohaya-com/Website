import { callFunction, setRememberMe, supabase } from "@/services/supabase";
import type { LoginRole } from "./schemas";

export type AuthErrorCode =
  | "INVALID_CREDENTIALS" | "RATE_LIMITED" | "ACCOUNT_PENDING" | "ACCOUNT_REJECTED" | "ACCOUNT_SUSPENDED"
  | "INVALID_INPUT" | "BACKEND_NOT_CONFIGURED" | "NETWORK" | "UNKNOWN";

export class AuthError extends Error {
  constructor(public code: AuthErrorCode | string) {
    super(code);
  }
}

interface LoginResponse {
  session?: { access_token: string; refresh_token: string };
  mfa_required?: boolean;
  error?: string;
}

export async function login(role: LoginRole, identifier: string, password: string, remember: boolean) {
  setRememberMe(remember);
  let res: { status: number; data: LoginResponse };
  try {
    res = await callFunction<LoginResponse>("auth-login", { role, identifier, password });
  } catch (e) {
    throw new AuthError(e instanceof Error && e.message === "BACKEND_NOT_CONFIGURED" ? "BACKEND_NOT_CONFIGURED" : "NETWORK");
  }
  if (res.status !== 200 || !res.data.session) throw new AuthError(res.data.error ?? "UNKNOWN");
  const { error } = await supabase().auth.setSession(res.data.session);
  if (error) throw new AuthError("UNKNOWN");
  return { mfaRequired: Boolean(res.data.mfa_required) };
}

export async function logout() {
  await supabase().auth.signOut({ scope: "local" });
}

export async function registerResident(input: {
  villaNumber: string; fullName: string; mobile: string; nationalId: string; password: string; confirmPassword: string;
}) {
  let res: { status: number; data: { error?: string } };
  try {
    res = await callFunction<{ error?: string }>("auth-register", input);
  } catch (e) {
    throw new AuthError(e instanceof Error && e.message === "BACKEND_NOT_CONFIGURED" ? "BACKEND_NOT_CONFIGURED" : "NETWORK");
  }
  if (res.status !== 201) throw new AuthError(res.data.error ?? "REGISTRATION_FAILED");
}

/** Server checks the current password (change-password Edge Function); throws AuthError with the server code. */
export async function changePassword(currentPassword: string, newPassword: string) {
  const { data } = await supabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new AuthError("UNAUTHENTICATED");
  let res: { status: number; data: { ok?: boolean; error?: string } };
  try {
    res = await callFunction("change-password", { currentPassword, newPassword }, token);
  } catch {
    throw new AuthError("NETWORK");
  }
  if (res.status !== 200 || !res.data.ok) throw new AuthError(res.data.error ?? "UNKNOWN");
}

/** Saves the language on the account (used for notifications). Best effort: the UI language already changed. */
export async function savePreferredLanguage(lang: "ar" | "en") {
  await supabase().rpc("set_preferred_language", { p_lang: lang });
}
