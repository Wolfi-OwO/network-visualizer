import type { ComponentType } from 'react'
import { Skeleton } from '../components/skeleton.tsx'

const RETRIED = 'netviz.chunk-reload'

/**
 * A route whose code is fetched when it is first opened. After a release an old tab asks for files that no longer
 * exist, so a failed fetch loads the target address as a fresh document once; a second failure within ten seconds is
 * a real outage and goes to the error page instead of reloading forever.
 */
export function lazyPage(
  path: string,
  load: () => Promise<{ default: ComponentType }>,
  address = `/${path.replace(/^\//, '')}`,
) {
  return {
    path,
    HydrateFallback: () => (
      <div className="p-6">
        <Skeleton className="h-8 w-64 max-w-full" />
      </div>
    ),
    lazy: async () => {
      try {
        return { Component: (await load()).default }
      } catch (error) {
        if (Date.now() - Number(sessionStorage.getItem(RETRIED) ?? 0) < 10_000) throw error
        sessionStorage.setItem(RETRIED, String(Date.now()))
        window.location.assign(address)
        return new Promise<never>(() => {})
      }
    },
  }
}
