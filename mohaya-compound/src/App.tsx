import { lazy, Suspense } from "react";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router";
import { OfflineBanner } from "@/components/offline-banner";
import { PageLoader } from "@/components/page-loader";

const DesignSystemPage = lazy(() => import("@/pages/design-system"));

const router = createBrowserRouter([
  // Phase 1: the homepage is built in Phase 3 after design approval.
  { path: "/", element: <Navigate to="/design-system" replace /> },
  { path: "/design-system", element: <DesignSystemPage /> },
  { path: "*", element: <Navigate to="/" replace /> },
]);

export function App() {
  return (
    <>
      <OfflineBanner />
      <Suspense fallback={<PageLoader />}>
        <RouterProvider router={router} />
      </Suspense>
    </>
  );
}
