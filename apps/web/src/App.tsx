import { lazy, Suspense } from 'react';
import { createBrowserRouter, Outlet, RouterProvider, ScrollRestoration } from 'react-router-dom';
import { RequireAuth, RedirectIfAuthed, FullPageSpinner } from '@/app/guards';
import LandingPage from '@/pages/landing';
import { LoginPage, RegisterPage } from '@/pages/auth';
import NotFoundPage from '@/pages/not-found';

// Everything behind auth is code-split so the landing page stays light.
const AppLayout = lazy(() => import('@/app/app-layout').then((m) => ({ default: m.AppLayout })));
const BotLayout = lazy(() => import('@/app/bot-layout').then((m) => ({ default: m.BotLayout })));
const DashboardPage = lazy(() => import('@/pages/dashboard'));
const BotOverviewPage = lazy(() => import('@/pages/bot/overview'));
const BotFlowsPage = lazy(() => import('@/pages/bot/flows'));
const BotLogsPage = lazy(() => import('@/pages/bot/logs'));
const BotDatabasePage = lazy(() => import('@/pages/bot/database'));
const BotSettingsPage = lazy(() => import('@/pages/bot/settings'));
const MarketplacePage = lazy(() => import('@/pages/marketplace/browse'));
const MarketplaceItemPage = lazy(() => import('@/pages/marketplace/item'));
const AccountSettingsPage = lazy(() => import('@/pages/account'));
const FlowEditorPage = lazy(() => import('@/features/editor'));

function Root() {
  return (
    <>
      <ScrollRestoration />
      <Outlet />
    </>
  );
}

const router = createBrowserRouter([
  {
    element: <Root />,
    children: [
      { path: '/', element: <LandingPage /> },
      {
        element: <RedirectIfAuthed />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/register', element: <RegisterPage /> },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            path: '/app/bots/:botId/flows/:flowId',
            element: (
              <Suspense fallback={<FullPageSpinner />}>
                <FlowEditorPage />
              </Suspense>
            ),
          },
          {
            path: '/app',
            element: (
              <Suspense fallback={<FullPageSpinner />}>
                <AppLayout />
              </Suspense>
            ),
            children: [
              { index: true, element: <DashboardPage /> },
              { path: 'marketplace', element: <MarketplacePage /> },
              { path: 'marketplace/:itemId', element: <MarketplaceItemPage /> },
              { path: 'settings', element: <AccountSettingsPage /> },
              {
                path: 'bots/:botId',
                element: <BotLayout />,
                children: [
                  { index: true, element: <BotOverviewPage /> },
                  { path: 'commands', element: <BotFlowsPage /> },
                  { path: 'logs', element: <BotLogsPage /> },
                  { path: 'database', element: <BotDatabasePage /> },
                  { path: 'settings', element: <BotSettingsPage /> },
                ],
              },
              { path: '*', element: <NotFoundPage inApp /> },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
