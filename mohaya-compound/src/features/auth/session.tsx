import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { isBackendConfigured, supabase } from "@/services/supabase";
import type { LoginRole } from "./schemas";

export interface Membership {
  compound_id: string;
  compound_slug: string;
  compound_name_ar: string;
  compound_name_en: string;
  maps_url?: string | null;
  role: LoginRole;
  villa_id: string | null;
  villa_number: string | null;
  is_primary: boolean;
}

export interface MyContext {
  profile: { id: string; full_name: string; mobile: string | null; status: "pending" | "active" | "rejected" | "suspended"; preferred_language: "ar" | "en"; national_id_last4: string | null };
  memberships: Membership[];
  registration: { status: string; villa_number: string; submitted_at: string } | null;
  aal: "aal1" | "aal2";
}

type SessionState =
  | { status: "loading" }
  | { status: "signed-out"; reason?: "expired" | "logout" }
  | { status: "signed-in"; context: MyContext };

interface SessionValue {
  state: SessionState;
  membership: Membership | null;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<SessionValue | null>(null);

export async function loadContext(): Promise<MyContext | null> {
  const { data, error } = await supabase().rpc("my_context");
  if (error) throw error;
  return (data as MyContext | null) ?? null;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>(isBackendConfigured ? { status: "loading" } : { status: "signed-out" });

  const refresh = useCallback(async () => {
    if (!isBackendConfigured) return setState({ status: "signed-out" });
    const { data } = await supabase().auth.getSession();
    if (!data.session) return setState({ status: "signed-out" });
    try {
      const context = await loadContext();
      setState(context ? { status: "signed-in", context } : { status: "signed-out" });
    } catch {
      setState({ status: "signed-out", reason: "expired" });
    }
  }, []);

  useEffect(() => {
    if (!isBackendConfigured) return;
    void refresh();
    const { data } = supabase().auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") setState((s) => ({ status: "signed-out", reason: s.status === "signed-in" ? "expired" : undefined }));
      if (event === "SIGNED_IN" || event === "MFA_CHALLENGE_VERIFIED") void refresh();
    });
    return () => data.subscription.unsubscribe();
  }, [refresh]);

  const signOut = useCallback(async () => {
    setState({ status: "signed-out", reason: "logout" });
    if (isBackendConfigured) await supabase().auth.signOut({ scope: "local" });
  }, []);

  const value = useMemo<SessionValue>(() => {
    const membership = state.status === "signed-in" ? (state.context.memberships[0] ?? null) : null;
    return { state, membership, refresh, signOut };
  }, [state, refresh, signOut]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession outside SessionProvider");
  return v;
}

export const HOME_BY_ROLE: Record<LoginRole, string> = { RESIDENT: "/resident", SECURITY_GUARD: "/guard", ADMIN: "/admin" };
