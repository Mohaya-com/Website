import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { PageLoader } from "@/components/page-loader";
import type { LoginRole } from "./schemas";
import { HOME_BY_ROLE, useSession } from "./session";

/**
 * UI-level routing only. Real authorization is enforced by RLS and RPC checks in the database.
 */
export function RequireRole({ role, children }: { role: LoginRole; children: ReactNode }) {
  const { state, membership } = useSession();
  const location = useLocation();

  if (state.status === "loading") return <PageLoader />;
  if (state.status === "signed-out") {
    const q = new URLSearchParams({ role: role === "RESIDENT" ? "resident" : role === "SECURITY_GUARD" ? "guard" : "admin" });
    if (state.reason) q.set("notice", state.reason);
    return <Navigate to={`/login?${q}`} replace state={{ from: location.pathname }} />;
  }
  if (state.context.profile.status !== "active" || !membership) return <Navigate to="/login?notice=expired" replace />;
  if (membership.role !== role) return <Navigate to={HOME_BY_ROLE[membership.role]} replace />;
  if (role === "ADMIN" && state.context.aal !== "aal2") return <Navigate to="/mfa" replace />;
  return <>{children}</>;
}
