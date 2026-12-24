import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Radio, LogIn, ArrowRight, Monitor, Router, Network, Tv } from 'lucide-react'
import { auth, type ProvidersInfo } from '../../lib/api/index.ts'
import { useAuth } from '../../context/auth-context.tsx'
import { appConfig } from '../../config/index.ts'
import { meta as deviceMeta } from '../network/device-catalog.tsx'

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.2 5.6c4.3-4 6.9-9.9 6.9-17z"
      />
      <path
        fill="#FBBC05"
        d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.2-5.6c-2 1.4-4.6 2.3-8.7 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"
      />
    </svg>
  )
}

function MicrosoftLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  )
}

type Point = {
  x: number
  y: number
  type: string
  label: string
  sub: string
  /** Where the catalogue only has a generic icon. */
  icon?: typeof Tv
}

const NODES: Record<string, Point> = {
  wan: { x: 64, y: 220, type: 'www', label: 'Internet', sub: '203.0.113.7' },
  rtr: { x: 214, y: 220, type: 'router', label: 'core-rtr', sub: '10.0.0.1' },
  sw1: { x: 374, y: 99, type: 'switch', label: 'sw-1', sub: '10.0.1.2' },
  sw2: { x: 374, y: 341, type: 'switch', label: 'sw-2', sub: '10.0.2.2' },
  pc: { x: 546, y: 62, type: 'laptop', label: 'laptop', sub: '10.0.1.10' },
  tv: { x: 546, y: 136, type: 'iot', label: 'smart-tv', sub: '10.0.1.11', icon: Tv },
  nas: { x: 546, y: 304, type: 'nas', label: 'nas', sub: '10.0.2.10' },
  web: { x: 546, y: 378, type: 'server', label: 'web', sub: '10.0.2.20' },
}
const HALF_W = 58
const curve = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  const m = (a.x + b.x) / 2
  return `M${a.x} ${a.y} C${m} ${a.y} ${m} ${b.y} ${b.x} ${b.y}`
}
// Links leave a device on its right edge and enter the next one on its left, like cables in two ports.
const LINKS = (
  [
    ['wan', 'rtr'],
    ['rtr', 'sw1'],
    ['rtr', 'sw2'],
    ['sw1', 'pc'],
    ['sw1', 'tv'],
    ['sw2', 'nas'],
    ['sw2', 'web'],
  ] as const
).map(([from, to]) => {
  const a = { x: NODES[from]!.x + HALF_W, y: NODES[from]!.y }
  const b = { x: NODES[to]!.x - HALF_W, y: NODES[to]!.y }
  return { id: from + to, a, b, d: curve(a, b) }
})
const link = (id: string) => LINKS.find((l) => l.id === id)!.d
// The visitor's own cable: up out of sw-2, between the two VLANs, to the right edge where the panel's port is.
const UPLINK = 'M374 319 C374 220 452 220 640 220'
const VLANS = [
  { name: 'vlan 10', y: 24 },
  { name: 'vlan 20', y: 266 },
]
const PACKETS = [
  { path: link('wanrtr'), color: '#ffa657', name: 'TLS', delay: 0 },
  { path: link('rtrsw1'), color: '#ffa657', name: 'TLS', delay: -1.6 },
  { path: link('sw1tv'), color: '#58a6ff', name: 'DNS', delay: -0.8 },
  { path: link('sw2nas'), color: '#5ec27f', name: 'SMB', delay: -2.4 },
]

function Packet({ path, color, name, delay }: (typeof PACKETS)[number]) {
  return (
    <g className="nv-pkt" style={{ offsetPath: `path('${path}')`, animationDelay: `${delay}s` }}>
      <circle r="9" fill={color} opacity="0.18" />
      <circle r="3.5" fill={color} />
      <text y="-11" textAnchor="middle" fontSize="8.5" fill={color} className="font-mono">
        {name}
      </text>
    </g>
  )
}

/** A device as the builder draws it: the catalogue's icon and colour, a name and an address. */
function Device({ node, order }: { node: Point; order: number }) {
  const meta = deviceMeta(node.type)
  const Icon = node.icon ?? meta.Icon
  const { color } = meta
  return (
    <g transform={`translate(${node.x - HALF_W} ${node.y - 22})`}>
      <g className="nv-node" style={{ animationDelay: `${order * 60}ms` }}>
        <rect
          width={HALF_W * 2}
          height="44"
          rx="9"
          fill="var(--bg-800)"
          stroke="var(--border-strong)"
        />
        <rect x="7" y="7" width="30" height="30" rx="7" fill={color} opacity="0.16" />
        <Icon x={13} y={13} width={18} height={18} color={color} aria-hidden="true" />
        <text x="45" y="19" fontSize="11.5" fontWeight="600" fill="var(--text-primary)">
          {node.label}
        </text>
        <text x="45" y="33" fontSize="9.5" fill="var(--text-muted)" className="font-mono">
          {node.sub}
        </text>
        <circle cx={HALF_W * 2 - 9} cy="9" r="2.5" fill="var(--live)" />
      </g>
    </g>
  )
}

/** The network the visitor is about to join. It sits level with the sign-in panel, which is its newest host. */
function NetworkCanvas({ linked }: { linked: boolean }) {
  return (
    <svg
      viewBox="0 0 640 440"
      preserveAspectRatio="xMaxYMid meet"
      role="img"
      aria-label="A running network: a router, two switches and four hosts in two VLANs, with one free cable leading to the sign-in panel"
      className="absolute inset-0 h-full w-full"
    >
      {VLANS.map((v) => (
        <g key={v.name}>
          <rect
            x="300"
            y={v.y}
            width="316"
            height="150"
            rx="18"
            fill="var(--accent-2)"
            fillOpacity="0.04"
            stroke="var(--accent-2)"
            strokeOpacity="0.22"
          />
          <text x="314" y={v.y + 18} fontSize="10" fill="var(--accent-2)" className="font-mono">
            {v.name}
          </text>
        </g>
      ))}
      {LINKS.map((l) => (
        <path key={l.id} d={l.d} fill="none" stroke="var(--bg-600)" strokeWidth="1.75" />
      ))}
      <path
        d={UPLINK}
        fill="none"
        stroke={linked ? 'var(--live)' : 'var(--text-muted)'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={linked ? undefined : '2 7'}
        className="transition-[stroke] duration-300"
      />
      {Object.values(NODES).map((n, i) => (
        <Device key={n.label} node={n} order={i} />
      ))}
      {LINKS.flatMap((l) => [
        <circle key={l.id + 'a'} cx={l.a.x} cy={l.a.y} r="2.75" fill="var(--text-muted)" />,
        <circle key={l.id + 'b'} cx={l.b.x} cy={l.b.y} r="2.75" fill="var(--text-muted)" />,
      ])}
      {PACKETS.map((packet) => (
        <Packet key={packet.path} {...packet} />
      ))}
      {linked && <Packet path={UPLINK} color="#5ec27f" name="DHCP" delay={0} />}
    </svg>
  )
}

export default function LoginPage() {
  const navigate = useNavigate()
  const { user, refresh } = useAuth()
  const [info, setInfo] = useState<ProvidersInfo | null>(null)
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    auth
      .providers()
      .then((r) => setInfo(r.data))
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (user) navigate('/', { replace: true })
  }, [user, navigate])
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('error')
    if (fromUrl) setError(fromUrl)
  }, [])

  const devLogin = async () => {
    if (!email.trim()) {
      setError('Enter an email')
      return
    }
    setBusy(true)
    setError('')
    try {
      await auth.devLogin(email.trim(), name.trim() || undefined)
      await refresh()
      navigate('/', { replace: true })
    } catch {
      setError('Login failed')
    } finally {
      setBusy(false)
    }
  }

  const providerButton =
    'flex items-center justify-center gap-3 w-full h-11 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-900)] text-sm font-medium text-[var(--text-primary)] transition-[background-color,border-color,transform] duration-200 hover:bg-[var(--bg-800)] hover:border-[var(--text-muted)] active:scale-[0.98]'

  const linked = /.+@.+\..+/.test(email.trim()) || busy

  return (
    <main
      id="main"
      tabIndex={-1}
      className="nv-canvas h-full w-full overflow-y-auto bg-[var(--bg-950)]"
    >
      <style>{`
        .nv-canvas { background-image: radial-gradient(var(--bg-700) 1px, transparent 1px); background-size: 22px 22px; }
        .nv-pkt { display: none; }
        @media (prefers-reduced-motion: no-preference) {
          .nv-pkt { display: inline; offset-rotate: 0deg; animation: nv-pkt 3.2s linear infinite; }
        }
        @media (prefers-reduced-motion: no-preference) {
          .nv-node { animation: nv-in 0.45s cubic-bezier(0.23, 1, 0.32, 1) both; }
        }
        @keyframes nv-in { from { opacity: 0; transform: translateY(6px); } }
        @keyframes nv-pkt { from { offset-distance: 0%; } to { offset-distance: 100%; } }
      `}</style>
      <div className="mx-auto grid min-h-full w-full max-w-[100rem] grid-rows-[auto_auto_1fr_auto] px-5 py-6 sm:px-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:grid-rows-[auto_1fr_auto] lg:py-8 [@media(max-height:760px)]:py-3 3xl:max-w-[120rem] [@media(min-width:2400px)_and_(min-height:1200px)]:[zoom:1.4]">
        <header className="flex items-center gap-2.5 lg:col-span-2">
          <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-[var(--bg-800)] border border-[var(--border-strong)]">
            <Radio size={18} className="text-[var(--accent)]" />
          </div>
          <span className="text-base font-semibold text-[var(--text-primary)]">
            {appConfig.name}
          </span>
        </header>

        <div className="relative hidden min-h-[22rem] lg:block">
          <NetworkCanvas linked={linked} />
        </div>

        {/* The sign-in panel is drawn like a device on that canvas, with its port on the side the cable arrives from. */}
        <section className="relative order-2 w-full max-w-sm justify-self-center self-start lg:order-none lg:max-w-none lg:self-center lg:my-6 [@media(max-height:760px)]:lg:my-2">
          <span
            aria-hidden="true"
            className={`absolute left-1/2 top-0 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-sm border-2 border-[var(--bg-950)] transition-colors duration-300 lg:left-0 lg:top-1/2 ${linked ? 'bg-[var(--live)]' : 'bg-[var(--text-muted)]'}`}
          />
          <div className="animate-rise overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-900)] shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--bg-800)] px-5 py-3">
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-[color-mix(in_srgb,var(--accent-2)_16%,transparent)]">
                  <Monitor size={17} aria-hidden="true" className="text-[var(--accent-2)]" />
                </span>
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">Sign in</h2>
              </div>
              <p
                aria-live="polite"
                className={`font-mono text-xs transition-colors duration-300 ${linked ? 'text-[var(--live)]' : 'text-[var(--text-muted)]'}`}
              >
                {linked ? 'link up' : 'no link yet'}
              </p>
            </div>
            <div className="p-5 [@media(max-height:760px)]:py-3">
              {error && (
                <div
                  role="alert"
                  className="mt-5 px-3 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-sm text-red-400"
                >
                  {error}
                </div>
              )}

              <div className="space-y-3 empty:hidden">
                {info?.providers.includes('google') && (
                  <a href={auth.oauthUrl('google')} className={providerButton}>
                    <GoogleLogo /> Continue with Google
                  </a>
                )}
                {info?.providers.includes('microsoft') && (
                  <a href={auth.oauthUrl('microsoft')} className={providerButton}>
                    <MicrosoftLogo /> Continue with Microsoft
                  </a>
                )}
                {info && info.providers.length === 0 && !info.devLogin && (
                  <p className="text-sm text-[var(--text-muted)]">
                    Sign-in is not set up on this server. You can still use it without an account.
                  </p>
                )}
              </div>

              {info?.devLogin && (
                <>
                  {info.providers.length > 0 && (
                    <div className="flex items-center gap-3 my-5 [@media(max-height:760px)]:my-2.5">
                      <div className="flex-1 h-px bg-[var(--border)]" />
                      <span className="text-xs text-[var(--text-muted)]">or local login</span>
                      <div className="flex-1 h-px bg-[var(--border)]" />
                    </div>
                  )}
                  <div className="space-y-3">
                    <label className="block text-xs text-[var(--text-secondary)]">
                      Email
                      <input
                        className="input w-full mt-1.5 h-11 [@media(max-height:760px)]:h-9 pointer-coarse:!h-11 text-sm"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && devLogin()}
                      />
                    </label>
                    <label className="block text-xs text-[var(--text-secondary)]">
                      Display name
                      <input
                        className="input w-full mt-1.5 h-11 [@media(max-height:760px)]:h-9 pointer-coarse:!h-11 text-sm"
                        placeholder="Optional"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && devLogin()}
                      />
                    </label>
                    <button
                      onClick={devLogin}
                      disabled={busy}
                      className="btn-primary w-full justify-center h-11"
                    >
                      <LogIn size={14} /> {busy ? 'Signing in…' : 'Continue'}
                    </button>
                  </div>
                </>
              )}

              <div className="flex items-center gap-3 my-5 [@media(max-height:760px)]:my-2.5">
                <div className="flex-1 h-px bg-[var(--border)]" />
                <span className="text-xs text-[var(--text-muted)]">or</span>
                <div className="flex-1 h-px bg-[var(--border)]" />
              </div>

              <button
                onClick={() => navigate('/')}
                className="group flex items-center justify-between w-full rounded-lg border border-dashed border-[var(--border-strong)] px-4 py-3 text-left transition-colors duration-200 hover:border-[var(--accent)] hover:bg-[var(--bg-800)]"
              >
                <span>
                  <span className="block text-sm font-medium text-[var(--text-primary)]">
                    Try it without an account
                  </span>
                  <span className="block mt-0.5 text-xs text-[var(--text-muted)]">
                    Your plan stays in this browser.
                  </span>
                </span>
                <ArrowRight
                  size={16}
                  className="text-[var(--text-muted)] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[var(--accent)]"
                />
              </button>
            </div>
          </div>
        </section>

        {/* Small screens get the same cable, running down into the panel. */}
        <div
          aria-hidden="true"
          className="order-1 flex flex-col items-center pt-6 [@media(max-height:500px)]:hidden lg:hidden"
        >
          <div className="flex items-center font-mono text-xs text-[var(--text-secondary)]">
            <span className="flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-800)] px-2.5 py-1.5">
              <Router size={14} className="text-[#58a6ff]" />
              core-rtr
            </span>
            <span className="h-px w-8 bg-[var(--border-strong)]" />
            <span className="flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-800)] px-2.5 py-1.5">
              <Network size={14} className="text-[#5ec27f]" />
              sw-2
            </span>
          </div>
          <span
            className={`h-8 w-0.5 ${linked ? 'bg-[var(--live)]' : 'bg-[var(--border-strong)]'}`}
          />
        </div>

        <footer className="order-3 mt-8 flex flex-col gap-1 lg:order-none lg:col-span-2 lg:mt-0 lg:flex-row lg:items-end lg:justify-between">
          <h1 className="max-w-2xl text-2xl font-semibold leading-tight tracking-tight text-[var(--text-primary)] xl:text-3xl [@media(max-height:760px)]:!text-xl">
            Draw the network. Watch the packets move.
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Your topologies are private to your account.
          </p>
        </footer>
      </div>
    </main>
  )
}
