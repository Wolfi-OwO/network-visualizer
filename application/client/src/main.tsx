import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import './styles/index.css'
import { router } from './router.tsx'
import { ToastProvider } from './context/toast-context.tsx'
import { AuthProvider } from './context/auth-context.tsx'
import HttpErrorGate from './components/core/http-error-gate.tsx'
import { SkipLink } from './components/core/skip-link.tsx'
import ConsentBanner from './components/core/consent-banner.tsx'
import UpdateBanner from './components/core/update-banner.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <ToastProvider>
        <SkipLink />
        <RouterProvider router={router} />
        <HttpErrorGate />
        <ConsentBanner />
        <UpdateBanner />
      </ToastProvider>
    </AuthProvider>
  </StrictMode>,
)
