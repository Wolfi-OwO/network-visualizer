import axios, { type AxiosInstance } from 'axios'

// Allow individual requests to opt out of the global error overlay (used by the
// routine auth check and admin polling, which expect 401/403 and handle it).
declare module 'axios' {
  export interface AxiosRequestConfig {
    silent?: boolean
  }
}

/** The browser event the global error listener reacts to. */
export const HTTP_ERROR_EVENT = 'netviz:httperror'
const HANDLED = new Set([401, 403, 404])

// Always listen for unauthorized / forbidden / not-found anywhere in the app and
// announce them in one consistent way; everything else is left to the caller.
function createClient(baseURL: string): AxiosInstance {
  const instance = axios.create({ baseURL, withCredentials: true })
  instance.interceptors.response.use(
    (res) => res,
    (err: { response?: { status?: number }; config?: { silent?: boolean } }) => {
      const status = err?.response?.status
      if (status && HANDLED.has(status) && !err?.config?.silent) {
        window.dispatchEvent(new CustomEvent(HTTP_ERROR_EVENT, { detail: { status } }))
      }
      return Promise.reject(err)
    },
  )
  return instance
}

/** Shared axios instance — all API calls go through `/api`.
 *  `withCredentials` sends the session cookie so per-user data works. */
export const api = createClient('/api')

/** Auth endpoints live under `/auth` (outside the `/api` prefix). */
export const authApi = createClient('/auth')

// `/auth/me` is also where a visitor without an account gets their guest cookie, so no network request may go out
// before it has answered: it would arrive as nobody and be given nothing that is kept. One call is shared while it is
// in flight, because two of them without a cookie would hand out two identities.
let pending: ReturnType<typeof requestMe> | null = null
let identified = false
let adventOpen = false

/** True while the server says the advent calendar is running; the browser's own clock has no say. */
export const isAdventOpen = () => adventOpen

function requestMe() {
  // The app waits for this answer before it paints, so it must not wait forever.
  return authApi.get('/me', { silent: true, timeout: 10_000 })
}

export function fetchMe() {
  pending ??= requestMe()
    .then((res) => {
      identified = true
      adventOpen = res.headers['x-advent-open'] === '1'
      return res
    })
    .finally(() => {
      pending = null
    })
  return pending
}

/** After signing out the browser may hold no guest cookie yet; ask again before the next network request. */
export function forgetIdentity() {
  identified = false
}

api.interceptors.request.use(async (config) => {
  // One retry, then the request fails. Sent without an identity it would be answered with a network that is not
  // stored, and every change to that one would be refused.
  if (!identified && config.url?.startsWith('/networks')) await fetchMe().catch(() => fetchMe())
  return config
})
