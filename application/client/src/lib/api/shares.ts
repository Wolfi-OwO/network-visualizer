import { api } from './client.ts'
import type { SharedNetwork } from '../share.ts'

export interface ShareLink {
  id: string
  name: string
  createdAt: number
  expiresAt: string
}

// silent: the dialog and the canvas report their own failures, so the global error overlay stays out of it.
export const shares = {
  create: (network: SharedNetwork) => api.post<ShareLink>('/shares', network, { silent: true }),
  get: (id: string) => api.get<unknown>(`/shares/${encodeURIComponent(id)}`, { silent: true }),
  list: () => api.get<{ items: ShareLink[] }>('/shares', { silent: true }),
  remove: (id: string) => api.delete(`/shares/${encodeURIComponent(id)}`, { silent: true }),
}
