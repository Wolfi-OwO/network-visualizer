import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'

/**
 * Registers the service worker and offers the new version once one is waiting. Without this an installed app
 * could keep running an old build for as long as one window stays open.
 */
export default function UpdateBanner() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    let registration: ServiceWorkerRegistration | undefined
    const offer = (worker: ServiceWorker | null) => {
      // Without a controller this is the first install: there is no old version to replace.
      if (worker?.state === 'installed' && navigator.serviceWorker.controller) setWaiting(worker)
    }
    navigator.serviceWorker
      .register('/sw.js')
      .then((r) => {
        registration = r
        offer(r.waiting)
        r.addEventListener('updatefound', () => {
          const next = r.installing
          next?.addEventListener('statechange', () => offer(next))
        })
      })
      .catch((error: unknown) => console.warn('service worker not registered', error))

    let reloading = false
    const hadController = !!navigator.serviceWorker.controller
    const reload = () => {
      if (!hadController || reloading) return
      reloading = true
      window.location.reload()
    }
    navigator.serviceWorker.addEventListener('controllerchange', reload)
    const check = () => document.visibilityState === 'visible' && registration?.update().catch(() => {})
    document.addEventListener('visibilitychange', check)
    const hourly = setInterval(check, 3_600_000)
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', reload)
      document.removeEventListener('visibilitychange', check)
      clearInterval(hourly)
    }
  }, [])

  if (!waiting) return null
  return (
    <div role="status" className="fixed bottom-3 left-3 right-3 z-[100] mx-auto flex max-w-sm items-center gap-3 rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-900)] px-3 py-2 shadow-xl">
      <RefreshCw size={14} className="shrink-0 text-[var(--accent-2)]" aria-hidden="true" />
      <p className="flex-1 text-xs text-[var(--text-primary)]">A new version of NetViz is ready.</p>
      <button type="button" className="btn-primary" onClick={() => waiting.postMessage('activate')}>Reload</button>
      <button type="button" className="btn-ghost" onClick={() => setWaiting(null)}>Later</button>
    </div>
  )
}
