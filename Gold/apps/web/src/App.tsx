import { createBrowserRouter, RouterProvider } from 'react-router';
import { Frame } from './components/Frame';
import { lazy, Suspense, type ComponentType } from 'react';
import { LoadState } from './components/ui';

const page = (load: () => Promise<{ default: ComponentType }>) => {
  const C = lazy(load);
  return (
    <Suspense fallback={<LoadState />}>
      <C />
    </Suspense>
  );
};

const router = createBrowserRouter([
  {
    element: <Frame />,
    children: [
      { path: '/', element: page(() => import('./screens/MainScreen')) },
      { path: '/events', element: page(() => import('./screens/EventsScreen')) },
      { path: '/forecast', element: page(() => import('./screens/ForecastScreen')) },
      { path: '/alerts', element: page(() => import('./screens/AlertsScreen')) },
      { path: '/stocks', element: page(() => import('./screens/StocksScreen')) },
      { path: '/opportunities', element: page(() => import('./screens/OpportunitiesScreen')) },
      { path: '/portfolio', element: page(() => import('./screens/PortfolioScreen')) },
      { path: '/assistant', element: page(() => import('./screens/AssistantScreen')) },
      { path: '/track-record', element: page(() => import('./screens/TrackRecordScreen')) },
      { path: '*', element: page(() => import('./screens/NotFoundScreen')) },
    ],
  },
  // الودجت لوحة عرض بعرض 860 كما في التصميم، خارج إطار الجوال.
  { path: '/widgets', element: page(() => import('./screens/WidgetsScreen')) },
]);

export function App() {
  return <RouterProvider router={router} />;
}
