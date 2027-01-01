import { createBrowserRouter } from 'react-router-dom'
import { RouteSeo } from './components/route-seo.tsx'
import RegularLayout from './layouts/regular-layout.tsx'
import AdminLayout from './layouts/admin-layout.tsx'
import ErrorPage from './layouts/error-page.tsx'
import DashboardPage from './pages/dashboard/dashboard-page.tsx'
import NotFoundPage from './pages/error/not-found-page.tsx'
import { lazyPage } from './lib/lazy-page.tsx'

// § 5 ECG requires the legal information to be available on the service itself,
// so each document gets an in-app route. The HTML is produced from the repo-root
// markdown at build time and lazy-loaded, so it costs the main bundle nothing.
const legalRoute = (path: string, load: () => Promise<{ title: string; html: string }>) =>
  lazyPage(path, async () => {
    const [{ title, html }, { default: LegalPage }] = await Promise.all([
      load(),
      import('./pages/legal/legal-page.tsx'),
    ])
    return { default: () => <LegalPage title={title} html={html} /> }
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
        ...lazyPage('/login', () => import('./pages/auth/login-page.tsx')),
        errorElement: <ErrorPage />,
      },
      {
        path: '/',
        element: <RegularLayout />,
        errorElement: <ErrorPage />,
        children: [
          { index: true, element: <DashboardPage /> },
          lazyPage('packets', () => import('./pages/packets/packet-capture-page.tsx')),
          lazyPage('network', () => import('./pages/network/network-builder-page.tsx')),
          lazyPage('cidr', () => import('./pages/cidr/cidr-calculator-page.tsx')),
          lazyPage('my-network', () => import('./pages/my-network/my-network-page.tsx')),
          lazyPage('leaderboard', () => import('./pages/leaderboard-page.tsx')),
          lazyPage('advent', () => import('./pages/advent/advent-page.tsx')),
          lazyPage('account', () => import('./pages/account/account-page.tsx')),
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
        children: [{ ...lazyPage('', () => import('./pages/admin/admin-page.tsx'), '/admin'), path: undefined, index: true }],
      },
    ],
  },
])
