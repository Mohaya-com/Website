import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const REMEMBER_KEY = "mohaya.remember";

/**
 * "Remember me": when on, the session lives in localStorage (survives restarts, still subject to
 * refresh-token expiry). When off, it lives in sessionStorage and ends with the browser tab.
 */
export function setRememberMe(remember: boolean) {
  try {
    localStorage.setItem(REMEMBER_KEY, remember ? "1" : "0");
  } catch {
    /* ignore */
  }
}

function sessionStore(): Storage {
  try {
    return localStorage.getItem(REMEMBER_KEY) === "1" ? localStorage : sessionStorage;
  } catch {
    return sessionStorage;
  }
}

const authStorage = {
  getItem: (k: string) => localStorage.getItem(k) ?? sessionStorage.getItem(k),
  setItem: (k: string, v: string) => {
    const store = sessionStore();
    (store === localStorage ? sessionStorage : localStorage).removeItem(k);
    store.setItem(k, v);
  },
  removeItem: (k: string) => {
    localStorage.removeItem(k);
    sessionStorage.removeItem(k);
  },
};

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const isBackendConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && !SUPABASE_ANON_KEY.startsWith("replace"));

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!isBackendConfigured) throw new Error("BACKEND_NOT_CONFIGURED");
  client ??= createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
    auth: { storage: authStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "mohaya.auth" },
  });
  return client;
}

/** Calls an Edge Function with the anon key (and the user's JWT when signed in). */
export async function callFunction<T>(name: string, body: unknown, accessToken?: string): Promise<{ status: number; data: T }> {
  if (!isBackendConfigured) throw new Error("BACKEND_NOT_CONFIGURED");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY!,
      Authorization: `Bearer ${accessToken ?? SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}
