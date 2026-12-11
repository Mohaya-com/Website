import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router";
import { OfflineBanner } from "@/components/offline-banner";
import { PageLoader } from "@/components/page-loader";
import { SessionProvider } from "@/features/auth/session";
import { RequireRole } from "@/features/auth/require-role";
import type { LoginRole } from "@/features/auth/schemas";

const HomePage = lazy(() => import("@/pages/home"));
const LoginPage = lazy(() => import("@/pages/login"));
const RegisterPage = lazy(() => import("@/pages/register"));
const MfaPage = lazy(() => import("@/pages/mfa"));
const DesignSystemPage = lazy(() => import("@/pages/design-system"));
const ResidentDashboard = lazy(() => import("@/pages/resident/dashboard"));
const GuardDashboard = lazy(() => import("@/pages/guard/dashboard"));
const AdminDashboard = lazy(() => import("@/pages/admin/dashboard"));
const LaterPage = lazy(() => import("@/pages/later"));

const guarded = (role: LoginRole, el: ReactNode) => <RequireRole role={role}>{el}</RequireRole>;
const later = (role: LoginRole, path: string) => ({ path, element: guarded(role, <LaterPage role={role} />) });

const router = createBrowserRouter([
  { path: "/", element: <HomePage /> },
  { path: "/login", element: <LoginPage /> },
  { path: "/register", element: <RegisterPage /> },
  { path: "/mfa", element: <MfaPage /> },
  { path: "/design-system", element: <DesignSystemPage /> },

  { path: "/resident", element: guarded("RESIDENT", <ResidentDashboard />) },
  later("RESIDENT", "/resident/*"),
  { path: "/guard", element: guarded("SECURITY_GUARD", <GuardDashboard />) },
  later("SECURITY_GUARD", "/guard/*"),
  { path: "/admin", element: guarded("ADMIN", <AdminDashboard />) },
  later("ADMIN", "/admin/*"),

  { path: "*", element: <Navigate to="/" replace /> },
]);

export function App() {
  return (
    <SessionProvider>
      <OfflineBanner />
      <Suspense fallback={<PageLoader />}>
        <RouterProvider router={router} />
      </Suspense>
    </SessionProvider>
  );
}
