import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router";
import { OfflineBanner } from "@/components/offline-banner";
import { UpdatePrompt } from "@/components/pwa-prompts";
import { NotificationsProvider } from "@/features/notifications/provider";
import { PageLoader } from "@/components/page-loader";
import { SessionProvider } from "@/features/auth/session";
import { RequireRole } from "@/features/auth/require-role";
import type { LoginRole } from "@/features/auth/schemas";

const HomePage = lazy(() => import("@/pages/home"));
const LoginPage = lazy(() => import("@/pages/login"));
const RegisterPage = lazy(() => import("@/pages/register"));
const PrivacyPage = lazy(() => import("@/pages/privacy"));
const DiagPage = lazy(() => import("@/pages/diag"));
const MfaPage = lazy(() => import("@/pages/mfa"));
const DesignSystemPage = lazy(() => import("@/pages/design-system"));
const ResidentDashboard = lazy(() => import("@/pages/resident/dashboard"));
const GuardDashboard = lazy(() => import("@/pages/guard/dashboard"));
const AdminDashboard = lazy(() => import("@/pages/admin/dashboard"));
const DeliveryEntryPage = lazy(() => import("@/pages/guard/delivery-entry"));
const ActiveVisitsPage = lazy(() => import("@/pages/guard/active-visits"));
const ResidentDeliveriesPage = lazy(() => import("@/pages/resident/deliveries"));
const ResidentVisitorsPage = lazy(() => import("@/pages/resident/visitors"));
const InviteNewPage = lazy(() => import("@/pages/resident/invite-new"));
const VisitorEntryPage = lazy(() => import("@/pages/guard/visitor-entry"));
const PassPage = lazy(() => import("@/pages/pass"));
const ResidentRequestsPage = lazy(() => import("@/pages/resident/requests"));
const RequestNewPage = lazy(() => import("@/pages/resident/request-new"));
const ResidentProfilePage = lazy(() => import("@/pages/resident/profile"));
const ResidentRequestDetailPage = lazy(() => import("@/pages/resident/request-detail"));
const AdminMaintenancePage = lazy(() => import("@/pages/admin/maintenance"));
const AdminMaintenanceDetailPage = lazy(() => import("@/pages/admin/maintenance-detail"));
const AdminTechniciansPage = lazy(() => import("@/pages/admin/technicians"));
const NotificationsPage = lazy(() => import("@/pages/notifications"));
const AdminReportsPage = lazy(() => import("@/pages/admin/reports"));
const VisitLogPage = lazy(() => import("@/pages/admin/visit-log"));
const AdminAlertsPage = lazy(() => import("@/pages/admin/alerts"));
const AdminAuditPage = lazy(() => import("@/pages/admin/audit"));
const AdminRegistrationsPage = lazy(() => import("@/pages/admin/registrations"));
const AdminVillasPage = lazy(() => import("@/pages/admin/villas"));
const AdminResidentsPage = lazy(() => import("@/pages/admin/residents"));
const AdminStaffPage = lazy(() => import("@/pages/admin/staff"));
const AdminSettingsPage = lazy(() => import("@/pages/admin/settings"));

const guarded = (role: LoginRole, el: ReactNode) => <RequireRole role={role}>{el}</RequireRole>;
/** Unknown paths inside a role area go back to that role's home. */
const roleFallback = (role: LoginRole, path: string, home: string) => ({ path, element: guarded(role, <Navigate to={home} replace />) });

const router = createBrowserRouter([
  { path: "/", element: <HomePage /> },
  { path: "/login", element: <LoginPage /> },
  { path: "/register", element: <RegisterPage /> },
  { path: "/privacy", element: <PrivacyPage /> },
  { path: "/diag", element: <DiagPage /> },
  { path: "/mfa", element: <MfaPage /> },
  { path: "/pass/:token", element: <PassPage /> },
  { path: "/design-system", element: <DesignSystemPage /> },

  { path: "/resident", element: guarded("RESIDENT", <ResidentDashboard />) },
  { path: "/resident/visitors", element: guarded("RESIDENT", <ResidentVisitorsPage />) },
  { path: "/resident/visitors/new", element: guarded("RESIDENT", <InviteNewPage />) },
  { path: "/resident/deliveries", element: guarded("RESIDENT", <ResidentDeliveriesPage />) },
  { path: "/resident/requests", element: guarded("RESIDENT", <ResidentRequestsPage />) },
  { path: "/resident/requests/new", element: guarded("RESIDENT", <RequestNewPage />) },
  { path: "/resident/requests/:id", element: guarded("RESIDENT", <ResidentRequestDetailPage />) },
  { path: "/resident/notifications", element: guarded("RESIDENT", <NotificationsPage role="RESIDENT" />) },
  { path: "/resident/profile", element: guarded("RESIDENT", <ResidentProfilePage />) },
  roleFallback("RESIDENT", "/resident/*", "/resident"),
  { path: "/guard", element: guarded("SECURITY_GUARD", <GuardDashboard />) },
  { path: "/guard/visitor", element: guarded("SECURITY_GUARD", <VisitorEntryPage />) },
  { path: "/guard/delivery", element: guarded("SECURITY_GUARD", <DeliveryEntryPage />) },
  { path: "/guard/checkout", element: guarded("SECURITY_GUARD", <ActiveVisitsPage mode="checkout" />) },
  { path: "/guard/inside", element: guarded("SECURITY_GUARD", <ActiveVisitsPage mode="inside" />) },
  { path: "/guard/notifications", element: guarded("SECURITY_GUARD", <NotificationsPage role="SECURITY_GUARD" />) },
  roleFallback("SECURITY_GUARD", "/guard/*", "/guard"),
  { path: "/admin", element: guarded("ADMIN", <AdminDashboard />) },
  { path: "/admin/maintenance", element: guarded("ADMIN", <AdminMaintenancePage />) },
  { path: "/admin/maintenance/:id", element: guarded("ADMIN", <AdminMaintenanceDetailPage />) },
  { path: "/admin/technicians", element: guarded("ADMIN", <AdminTechniciansPage />) },
  { path: "/admin/reports", element: guarded("ADMIN", <AdminReportsPage />) },
  { path: "/admin/visitors", element: guarded("ADMIN", <VisitLogPage key="visitors" mode="visitors" />) },
  { path: "/admin/deliveries", element: guarded("ADMIN", <VisitLogPage key="deliveries" mode="deliveries" />) },
  { path: "/admin/alerts", element: guarded("ADMIN", <AdminAlertsPage />) },
  { path: "/admin/audit", element: guarded("ADMIN", <AdminAuditPage />) },
  { path: "/admin/registrations", element: guarded("ADMIN", <AdminRegistrationsPage />) },
  { path: "/admin/villas", element: guarded("ADMIN", <AdminVillasPage />) },
  { path: "/admin/residents", element: guarded("ADMIN", <AdminResidentsPage />) },
  { path: "/admin/guards", element: guarded("ADMIN", <AdminStaffPage />) },
  { path: "/admin/settings", element: guarded("ADMIN", <AdminSettingsPage />) },
  { path: "/admin/notifications", element: guarded("ADMIN", <NotificationsPage role="ADMIN" />) },
  roleFallback("ADMIN", "/admin/*", "/admin"),

  { path: "*", element: <Navigate to="/" replace /> },
]);

export function App() {
  return (
    <SessionProvider>
      <NotificationsProvider>
        <OfflineBanner />
        <Suspense fallback={<PageLoader />}>
          <RouterProvider router={router} />
        </Suspense>
        <UpdatePrompt />
      </NotificationsProvider>
    </SessionProvider>
  );
}
