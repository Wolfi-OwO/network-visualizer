import { createBrowserRouter } from 'react-router-dom'
import { RouteSeo } from './components/route-seo.tsx'
import RegularLayout from './layouts/regular-layout.tsx'
import AdminLayout from './layouts/admin-layout.tsx'
import ErrorPage from './layouts/error-page.tsx'
import DashboardPage from './pages/dashboard/dashboard-page.tsx'
import PacketCapturePage from './pages/packets/packet-capture-page.tsx'
import NetworkBuilderPage from './pages/network/network-builder-page.tsx'
import CIDRCalculatorPage from './pages/cidr/cidr-calculator-page.tsx'
import MyNetworkPage from './pages/my-network/my-network-page.tsx'
import LeaderboardPage from './pages/leaderboard-page.tsx'
import AdminPage from './pages/admin/admin-page.tsx'
import LoginPage from './pages/auth/login-page.tsx'
import LegalPage from './pages/legal/legal-page.tsx'
import AccountPage from './pages/account/account-page.tsx'
import NotFoundPage from './pages/error/not-found-page.tsx'

// § 5 ECG requires the legal information to be available on the service itself,
// so each document gets an in-app route. The HTML is produced from the repo-root
// markdown at build time and lazy-loaded, so it costs the main bundle nothing.
const legalRoute = (path: string, load: () => Promise<{ title: string; html: string }>) => ({
  path,
  lazy: async () => {
    const { title, html } = await load()
    return { Component: () => <LegalPage title={title} html={html} /> }
  },
})

// URL <-> layout/page mapping (React Browser Router).
// NOTE: the status page is not a route here — it is served on its own `status.`
// subdomain (see main.tsx), the way status.discord.com / status.anthropic.com do.
export const router = createBrowserRouter([
  {
    element: <RouteSeo />,
    // Anything that escapes the per-route boundaries below used to fall through to React Router's default screen.
    errorElement: <ErrorPage />,
    children: [
      {
        path: '/login',
        element: <LoginPage />,
        errorElement: <ErrorPage />,
      },
      {
        path: '/',
        element: <RegularLayout />,
        errorElement: <ErrorPage />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'packets', element: <PacketCapturePage /> },
          { path: 'network', element: <NetworkBuilderPage /> },
          { path: 'cidr', element: <CIDRCalculatorPage /> },
          { path: 'my-network', element: <MyNetworkPage /> },
          { path: 'leaderboard', element: <LeaderboardPage /> },
          { path: 'account', element: <AccountPage /> },
          legalRoute('privacy', () => import('virtual:legal/privacy')),
          legalRoute('impressum', () => import('virtual:legal/impressum')),
          legalRoute('terms', () => import('virtual:legal/terms')),
          { path: '*', element: <NotFoundPage /> },
        ],
      },
      {
        path: '/admin',
        element: <AdminLayout />,
        errorElement: <ErrorPage />,
        children: [{ index: true, element: <AdminPage /> }],
      },
    ],
  },
])
