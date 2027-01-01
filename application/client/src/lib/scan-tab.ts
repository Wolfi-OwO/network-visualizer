/**
 * Brings the scan back to the tab that showed the command. Tab and scanner share a code that is part of the command.
 * The scanner encrypts its result with it, the server passes it on to the waiting tab and cannot read it.
 */
const KEY = 'netviz.scan-tab'
const WAIT = 45 * 60_000 // long enough to read, run and type a password

interface Tab {
  code: string
  until: number
}

function read(): Tab {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? '') as Tab
    if (/^[\w-]{22}$/.test(saved.code)) return saved
  } catch {
    // none yet, or storage is off
  }
  const code = base64(crypto.getRandomValues(new Uint8Array(16)))
  return save({ code, until: 0 })
}

function save(tab: Tab): Tab {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(tab))
  } catch {
    // the code then lasts until the page is reloaded
  }
  return tab
}

function base64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const text = (value: string) => new TextEncoder().encode(value)

async function derive(code: string, use: string): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', text(code), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, text(use)))
}

export async function boxId(code: string): Promise<string> {
  const bytes = await derive(code, 'netviz box')
  return [...bytes.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The packed scan, as it would stand behind "#scan=". Throws when it was not locked with this code. */
export async function unlock(code: string, data: string): Promise<string> {
  const raw = Uint8Array.from(atob(data.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  const locked = raw.slice(0, -32)
  const seal = await crypto.subtle.importKey('raw', await derive(code, 'netviz seal'), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  if (!(await crypto.subtle.verify('HMAC', seal, raw.slice(-32), locked))) throw new Error('This scan does not belong to this tab.')
  const lock = await crypto.subtle.importKey('raw', await derive(code, 'netviz lock'), 'AES-CTR', false, ['decrypt'])
  const plain = await crypto.subtle.decrypt({ name: 'AES-CTR', counter: locked.slice(0, 16), length: 128 }, lock, locked.slice(16))
  return base64url(new Uint8Array(plain))
}

function base64url(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 8190) out += btoa(String.fromCharCode(...bytes.subarray(i, i + 8190))) // a multiple of 3: no padding inside
  return out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
    signal.addEventListener('abort', () => resolve(), { once: true })
  })

export const scanTab = {
  code: () => read().code,
  /** Someone copied the command: a scan may arrive for a while. Survives a reload. */
  expect: () => save({ ...read(), until: Date.now() + WAIT }),
  done: () => save({ ...read(), until: 0 }),
  expecting: () => read().until > Date.now(),

  /** Waits for scans until the time is up or the signal ends it. */
  async listen(signal: AbortSignal, arrived: (packed: string) => void): Promise<void> {
    const { code } = read()
    const id = await boxId(code)
    while (!signal.aborted && scanTab.expecting()) {
      try {
        const res = await fetch(`/api/scans/${id}`, { signal, cache: 'no-store' })
        if (res.status === 200) arrived(await unlock(code, ((await res.json()) as { data: string }).data))
        else if (res.status !== 204) await pause(5000, signal)
      } catch {
        await pause(3000, signal) // offline, or the server restarts
      }
    }
  },
}
