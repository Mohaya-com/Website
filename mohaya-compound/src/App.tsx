import { lazy, Suspense } from "react";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router";
import { OfflineBanner } from "@/components/offline-banner";
import { PageLoader } from "@/components/page-loader";

const HomePage = lazy(() => import("@/pages/home"));
const DesignSystemPage = lazy(() => import("@/pages/design-system"));

const router = createBrowserRouter([
  { path: "/", element: <HomePage /> },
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
