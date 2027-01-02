import { useEffect, useRef, useState } from 'react'
import type { FormEvent, MutableRefObject, ReactNode } from 'react'
import { ArrowLeft, Cable, Globe, Laptop, Minus, Monitor, RotateCw, SquareTerminal, Wifi, WifiOff, X } from 'lucide-react'
import { simulate, type NetworkPayload, type PageResult } from '../../lib/api/simulate.ts'
import type { NetworkInterface, NetworkNodeConfig, RoutingTableEntry } from '../../types/index.ts'
import TerminalPanel, { type Session } from './terminal-panel.tsx'

type App = 'terminal' | 'network' | 'browser'

export interface Link {
  wired: boolean
  /** Name of the Wi-Fi network the computer is on, if any. */
  ssid?: string
  visible: { name: string; rssi: number }[]
}

interface Props {
  nodeId: string
  name: string
  type: string
  config: NetworkNodeConfig
  link: Link
  /** Web servers in the drawing, offered on the browser's start page. */
  sites: { label: string; address: string }[]
  targets: string[]
  sessions: MutableRefObject<Map<string, Session>>
  getNetwork: () => NetworkPayload
  onConfig: (config: NetworkNodeConfig) => void
  onClose: () => void
}

const APPS: { id: App; label: string; Icon: typeof Globe; tint: string }[] = [
  { id: 'terminal', label: 'Command Prompt', Icon: SquareTerminal, tint: 'text-[var(--accent-2)]' },
  { id: 'network', label: 'Network settings', Icon: Wifi, tint: 'text-[var(--accent)]' },
  { id: 'browser', label: 'Web browser', Icon: Globe, tint: 'text-sky-300' },
]

const field =
  'min-h-9 w-full rounded-[4px] border border-[var(--border-strong)] bg-[var(--bg-950)] px-2 text-base text-[var(--text-primary)] outline-none focus-visible:border-[var(--accent)] disabled:opacity-50 sm:text-sm [@media(pointer:coarse)]:min-h-11'
const button =
  'min-h-9 rounded-[4px] border border-[var(--border-strong)] px-3 text-sm text-[var(--text-primary)] transition-[background-color,border-color,transform] duration-150 hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] active:scale-[0.97] disabled:opacity-40 [@media(pointer:coarse)]:min-h-11'

export default function LaptopDesktop(props: Props) {
  const { name, type, link, onClose } = props
  const [app, setApp] = useState<App | null>(null)
  const dialog = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    dialog.current?.querySelector<HTMLElement>('[data-app]')?.focus()
    return () => opener?.focus?.()
  }, [])

  // Leaving an app puts focus back on its desktop icon.
  const closeApp = () => {
    const was = app
    setApp(null)
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>(`[data-app="${was}"]`)?.focus())
  }

  const Online = link.wired ? Cable : link.ssid ? Wifi : WifiOff
  const linkText = link.wired ? 'Ethernet' : (link.ssid ?? 'Not connected')
  const Device = type === 'laptop' ? Laptop : Monitor
  const open = APPS.find((a) => a.id === app)

  return (
    <div
      ref={dialog}
      role="dialog"
      tabIndex={-1}
      aria-label={`${name}, desktop`}
      className="laptop-in laptop-window outline-none absolute inset-0 z-40 flex flex-col overflow-hidden border border-[var(--border-strong)] bg-[var(--bg-800)] sm:inset-4 sm:rounded-lg sm:shadow-2xl"
      onKeyDown={(e) => {
        // The canvas listens for Delete and Backspace; typing here must not reach it.
        e.stopPropagation()
        if (e.key === 'Escape') (app ? closeApp : onClose)()
      }}
    >
      <div className="relative min-h-0 flex-1 bg-[var(--laptop-screen)]">
        <ul className="flex h-full flex-col flex-wrap content-start gap-1 p-3" inert={app !== null}>
          {APPS.map(({ id, label, Icon, tint }) => (
            <li key={id}>
              <button
                type="button"
                data-app={id}
                onClick={() => setApp(id)}
                className="flex w-24 flex-col items-center gap-1.5 rounded-md p-2 text-center text-xs text-[var(--text-primary)] transition-colors hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
              >
                <Icon size={30} strokeWidth={1.6} className={tint} aria-hidden="true" />
                {label}
              </button>
            </li>
          ))}
        </ul>

        <dl className="pointer-events-none absolute bottom-3 right-4 grid grid-cols-[auto_auto] justify-end gap-x-3 text-right text-xs text-sky-100/80" inert={app !== null}>
          <dt>Computer</dt>
          <dd className="font-mono text-sky-50">{name}</dd>
          <dt>Network</dt>
          <dd className="font-mono text-sky-50">{linkText}</dd>
          <dt>IP address</dt>
          <dd className="font-mono text-sky-50">{props.config.dhcpClient ? 'Automatic (DHCP)' : (props.config.interfaces?.[0]?.ipAddress ?? 'none')}</dd>
        </dl>

        {open && (
          <section key={open.id} aria-label={open.label} className="laptop-app-in absolute inset-0 flex flex-col bg-[var(--bg-900)] sm:inset-3 sm:rounded-md sm:border sm:border-[var(--border-strong)]">
            <header className="flex items-center gap-2 border-b border-[var(--border)] py-0.5 pl-3 pr-1">
              <open.Icon size={14} className={open.tint} aria-hidden="true" />
              <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--text-primary)]">{open.label}</h2>
              <button type="button" onClick={closeApp} aria-label="Back to the desktop" className="p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] [@media(pointer:coarse)]:p-3.5">
                <Minus size={15} />
              </button>
            </header>
            <div className="min-h-0 flex-1">
              {open.id === 'terminal' && (
                <TerminalPanel
                  embedded
                  nodeId={props.nodeId}
                  name={name}
                  windows
                  targets={props.targets}
                  sessions={props.sessions}
                  getNetwork={props.getNetwork}
                  animate={() => new Promise((resolve) => setTimeout(resolve, 150))}
                  onClose={closeApp}
                />
              )}
              {open.id === 'network' && <NetworkSettings {...props} />}
              {open.id === 'browser' && <Browser {...props} />}
            </div>
          </section>
        )}
      </div>

      <footer className="flex items-center gap-1 border-t border-[var(--border)] bg-[var(--bg-950)] px-2 py-1">
        <button type="button" onClick={() => (app ? closeApp() : undefined)} aria-label="Show the desktop" className="flex min-w-0 items-center gap-2 rounded px-2 py-1.5 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-800)]">
          <Device size={16} className="shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <span className="hidden max-w-32 truncate sm:inline">{name}</span>
        </button>
        {APPS.map(({ id, label, Icon, tint }) => (
          <button
            key={id}
            type="button"
            onClick={() => setApp(id)}
            aria-label={label}
            aria-pressed={app === id}
            title={label}
            className="rounded border-b-2 border-transparent p-2 hover:bg-[var(--bg-800)] aria-pressed:border-[var(--accent)] aria-pressed:bg-[var(--bg-800)] [@media(pointer:coarse)]:p-3"
          >
            <Icon size={18} className={tint} aria-hidden="true" />
          </button>
        ))}
        <button type="button" onClick={() => setApp('network')} className="ml-auto flex min-w-0 items-center gap-1.5 rounded px-2 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-800)] [@media(pointer:coarse)]:py-3">
          <Online size={15} className="shrink-0" aria-hidden="true" />
          <span className="max-w-28 truncate">{linkText}</span>
        </button>
        <button type="button" onClick={onClose} aria-label={`Close ${name}`} className="rounded p-2 text-[var(--text-muted)] hover:bg-[var(--bg-800)] hover:text-[var(--text-primary)] [@media(pointer:coarse)]:p-3">
          <X size={16} />
        </button>
      </footer>
    </div>
  )
}

const isIp = (s: string) => /^(\d{1,3}\.){3}\d{1,3}$/.test(s) && s.split('.').every((o) => Number(o) <= 255)
const prefixOfMask = (mask: string): number | null => {
  const bits = mask.split('.').map((o) => Number(o).toString(2).padStart(8, '0')).join('')
  return isIp(mask) && /^1*0*$/.test(bits) ? bits.indexOf('0') === -1 ? 32 : bits.indexOf('0') : null
}
const isDefault = (r: RoutingTableEntry) => r.type === 'default' || (r.destination === '0.0.0.0' && r.mask === '0.0.0.0')

function NetworkSettings({ nodeId, config, link, getNetwork, onConfig }: Props) {
  const iface: NetworkInterface | undefined = config.interfaces?.[0]
  const [form, setForm] = useState({
    auto: config.dhcpClient === true,
    ip: iface?.ipAddress ?? '',
    mask: iface?.subnetMask ?? '255.255.255.0',
    gateway: config.routingTable?.find(isDefault)?.gateway ?? '',
    dns: config.dnsServers ?? '',
  })
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [status, setStatus] = useState('Reading the current settings…')
  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }))
    setSaved(false)
  }

  // The engine works out leases, so the current values are asked for, not guessed here.
  const key = JSON.stringify([config, link.wired, link.ssid])
  useEffect(() => {
    let stale = false
    // One tick, so the canvas holds the new settings and Wi-Fi links before they are sent.
    const timer = setTimeout(() => {
      simulate
        .command({ ...getNetwork(), nodeId, line: 'ipconfig /all', neighbors: [] })
        .then(({ data }) => !stale && setStatus(data.steps.flatMap((s) => s.lines).join('\n').trim()))
        .catch(() => !stale && setStatus('The current settings could not be read. Check your connection.'))
    }, 60)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [key, nodeId, getNetwork])

  const apply = (e: FormEvent) => {
    e.preventDefault()
    const dns = form.dns.split(/[,\s]+/).filter(Boolean)
    const prefix = prefixOfMask(form.mask.trim())
    if (dns.some((a) => !isIp(a))) return setError('DNS server must be an IP address, for example 192.168.1.2.')
    if (!form.auto) {
      if (!isIp(form.ip.trim())) return setError('IP address must look like 192.168.1.20.')
      if (prefix === null) return setError('Subnet mask must look like 255.255.255.0.')
      if (form.gateway.trim() && !isIp(form.gateway.trim())) return setError('Gateway must be an IP address or empty.')
    }
    setError('')
    const first: NetworkInterface = iface ?? { name: 'eth0', status: 'up' }
    const routes = (config.routingTable ?? []).filter((r) => !isDefault(r))
    if (!form.auto && form.gateway.trim())
      routes.push({ id: `${nodeId}-default`, destination: '0.0.0.0', mask: '0.0.0.0', gateway: form.gateway.trim(), interface: first.name, metric: 1, type: 'default' })
    onConfig({
      ...config,
      dhcpClient: form.auto,
      dnsServers: dns.join(', ') || undefined,
      interfaces: [
        form.auto
          ? { ...first, ipAddress: undefined, subnetMask: undefined, cidr: undefined }
          : { ...first, ipAddress: form.ip.trim(), subnetMask: form.mask.trim(), cidr: `/${prefix}` },
        ...(config.interfaces?.slice(1) ?? []),
      ],
      routingTable: routes,
    })
    setSaved(true)
  }

  const text = (key: 'ip' | 'mask' | 'gateway' | 'dns', label: string, disabled: boolean, placeholder: string) => (
    <label className="grid gap-1 text-xs text-[var(--text-secondary)]">
      {label}
      <input className={field} value={form[key]} disabled={disabled} placeholder={placeholder} inputMode="decimal" autoComplete="off" onChange={(e) => set({ [key]: e.target.value })} />
    </label>
  )

  return (
    <div className="h-full overflow-auto p-3 sm:p-4">
      <div className="grid max-w-3xl gap-5 md:grid-cols-2">
        <div className="grid content-start gap-5">
          <section aria-label="Connection" className="grid gap-1.5">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Connection</h3>
            {link.wired && <p className="text-sm text-[var(--text-secondary)]">Connected by Ethernet cable.</p>}
            {!link.wired && !link.visible.length && <p className="text-sm text-[var(--text-secondary)]">No Wi-Fi network in range. Move the computer closer to an access point, or connect a cable.</p>}
            {!link.wired &&
              link.visible.map((w) => (
                <button
                  key={w.name}
                  type="button"
                  aria-pressed={link.ssid === w.name}
                  onClick={() => onConfig({ ...config, wifiNetwork: w.name })}
                  className={`${button} flex items-center gap-2 text-left aria-pressed:border-[var(--accent)] aria-pressed:bg-[var(--bg-800)]`}
                >
                  <Wifi size={15} className={w.rssi > -67 ? 'text-[var(--accent-2)]' : 'text-[var(--accent)]'} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{w.name}</span>
                  <span className="text-xs text-[var(--text-muted)]">{link.ssid === w.name ? 'Connected' : `${w.rssi} dBm`}</span>
                </button>
              ))}
          </section>

          <form onSubmit={apply} className="grid gap-2" noValidate>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">IP settings</h3>
            <label className="flex min-h-9 items-center gap-2 text-sm text-[var(--text-primary)]">
              <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={form.auto} onChange={(e) => set({ auto: e.target.checked })} />
              Get an address automatically (DHCP)
            </label>
            {text('ip', 'IP address', form.auto, '192.168.1.20')}
            {text('mask', 'Subnet mask', form.auto, '255.255.255.0')}
            {text('gateway', 'Default gateway', form.auto, '192.168.1.1')}
            {text('dns', 'DNS server', false, form.auto ? 'From DHCP' : '192.168.1.2')}
            {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
            <div className="flex items-center gap-3">
              <button type="submit" className={`${button} border-[var(--accent)] bg-[var(--accent)] font-semibold !text-[var(--bg-950)]`}>
                Save settings
              </button>
              <span role="status" className="text-sm text-[var(--accent-2)]">{saved ? 'Settings saved' : ''}</span>
            </div>
          </form>
        </div>

        <section aria-label="Current status" className="min-w-0">
          <h3 className="mb-1.5 text-sm font-semibold text-[var(--text-primary)]">Current status</h3>
          <pre className="overflow-x-auto rounded-[4px] bg-[var(--bg-950)] p-3 font-mono text-[11px] leading-5 text-[var(--text-secondary)]">{status}</pre>
        </section>
      </div>
    </div>
  )
}

const PROBLEMS: Record<NonNullable<PageResult['problem']>['kind'], { title: string; hint: string }> = {
  address: { title: 'That address cannot be opened', hint: 'Check the spelling of the address.' },
  dns: { title: 'Server name not found', hint: 'Check the DNS server in the network settings. nslookup shows what it answers.' },
  network: { title: 'The server cannot be reached', hint: 'Check the IP settings and the cables. ping and tracert show where it stops.' },
  blocked: { title: 'The connection was blocked', hint: 'A firewall on the way does not let this through.' },
  refused: { title: 'The connection was refused', hint: 'The device is there, but nothing on it serves web pages on that port.' },
}

function Browser({ nodeId, sites, getNetwork }: Props) {
  const [address, setAddress] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [result, setResult] = useState<PageResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  // Only the latest request may paint.
  const latest = useRef(0)

  const load = async (to: string) => {
    const wanted = to.trim()
    if (!wanted) return
    const mine = ++latest.current
    setAddress(wanted)
    setLoading(true)
    setFailed(false)
    try {
      const { data } = await simulate.page({ ...getNetwork(), nodeId, address: wanted })
      if (mine === latest.current) setResult(data)
    } catch {
      if (mine === latest.current) setFailed(true)
    } finally {
      if (mine === latest.current) setLoading(false)
    }
  }
  const go = (to: string) => {
    setHistory((h) => [...h, to])
    load(to)
  }
  const back = () => {
    const rest = history.slice(0, -1)
    setHistory(rest)
    if (rest.length) load(rest[rest.length - 1])
    else {
      latest.current++
      setResult(null)
      setAddress('')
      setLoading(false)
      setFailed(false)
    }
  }
  const icon = (label: string, onClick: () => void, disabled: boolean, children: ReactNode) => (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="rounded p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-800)] disabled:opacity-40 [@media(pointer:coarse)]:p-3">
      {children}
    </button>
  )

  return (
    <div className="flex h-full flex-col">
      <form
        className="flex items-center gap-1 border-b border-[var(--border)] px-2 py-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          go(address)
        }}
      >
        {icon('Back', back, !history.length, <ArrowLeft size={16} />)}
        {icon('Reload', () => load(history[history.length - 1] ?? ''), !history.length, <RotateCw size={15} className={loading ? 'animate-spin motion-reduce:animate-none' : ''} />)}
        <input className={field} aria-label="Web address" placeholder="Type a name or an IP address" value={address} onChange={(e) => setAddress(e.target.value)} autoCapitalize="off" autoComplete="off" spellCheck={false} maxLength={200} enterKeyHint="go" />
        <button type="submit" className={button}>Go</button>
      </form>
      <div aria-live="polite" aria-busy={loading} className={`min-h-0 flex-1 overflow-auto p-4 transition-opacity duration-150 ${loading ? 'opacity-50' : ''}`}>
        {failed ? (
          <p className="text-sm text-[var(--text-secondary)]">The page could not be simulated. Check your internet connection and try again.</p>
        ) : result?.problem ? (
          <div className="max-w-[60ch]">
            <h3 className="text-xl font-semibold text-[var(--text-primary)]">{PROBLEMS[result.problem.kind].title}</h3>
            <p className="mt-2 text-sm text-[var(--text-primary)]">{result.problem.detail}</p>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">{PROBLEMS[result.problem.kind].hint}</p>
          </div>
        ) : result?.page ? (
          // The page text comes from whoever drew the network, so it is printed as text and never as HTML.
          <article className="max-w-[65ch]">
            <h3 className="text-2xl font-semibold text-[var(--text-primary)]">{result.page.title}</h3>
            <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[var(--text-primary)]">{result.page.body}</p>
            <p className="mt-6 border-t border-[var(--border)] pt-2 text-xs text-[var(--text-muted)]">Served by {result.page.server} at {result.ip}</p>
          </article>
        ) : loading ? null : (
          <div className="max-w-[60ch]">
            <h3 className="text-lg font-semibold text-[var(--text-primary)]">Websites in this network</h3>
            {sites.length ? (
              <ul className="mt-2 grid gap-1">
                {sites.map((s) => (
                  <li key={s.address}>
                    <button type="button" className={`${button} w-full text-left`} onClick={() => go(s.address)}>
                      {s.label} <span className="text-[var(--text-muted)]">{s.address}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-[var(--text-secondary)]">None yet. Add a server, switch on its HTTP service and write a page in its properties.</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
