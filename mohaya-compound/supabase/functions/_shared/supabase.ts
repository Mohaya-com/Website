// Deno-only Supabase clients.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "./env.ts";

const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

/** Service-role client — bypasses RLS. Use only for service-only RPCs and auth admin calls. */
export function serviceClient(): SupabaseClient {
  return createClient(config.supabaseUrl(), config.serviceKey(), opts);
}

/** Anonymous client (for password sign-in). */
export function anonClient(): SupabaseClient {
  return createClient(config.supabaseUrl(), config.anonKey(), opts);
}

/** Client acting as the caller (their JWT) — RLS and app.is_admin() apply. */
export function callerClient(authHeader: string): SupabaseClient {
  return createClient(config.supabaseUrl(), config.anonKey(), { ...opts, global: { headers: { Authorization: authHeader } } });
}

/** Extracts the stable error code (Postgres HINT) from a PostgREST error. */
export function errorCode(error: { hint?: string | null; message?: string } | null): string {
  return error?.hint || error?.message || "UNKNOWN";
}
