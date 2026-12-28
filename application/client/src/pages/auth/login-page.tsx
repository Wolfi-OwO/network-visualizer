import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Radio, LogIn, ArrowRight, Monitor, Tv, Play, Pause } from 'lucide-react'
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
// The visitor's own cable: up out of sw-2, between the two VLANs, to the right edge where the panel's port is.
const UPLINK = 'M374 319 C374 220 452 220 640 220'
const VLANS = [
  { name: 'vlan 10', y: 24 },
  { name: 'vlan 20', y: 266 },
]
// Traffic is dealt at random (which conversation, how fast, how long the pause after it), so the picture
// never settles into a pattern the eye can predict. `net` is wherever the visitor's cable is plugged in.
const CONVERSATIONS = [
  { name: 'TLS', color: '#ffa657', route: ['pc', 'sw1', 'rtr', 'wan'] },
  { name: 'DNS', color: '#58a6ff', route: ['tv', 'sw1', 'rtr'] },
  { name: 'SMB', color: '#5ec27f', route: ['pc', 'sw1', 'rtr', 'sw2', 'nas'] },
  { name: 'HTTP', color: '#e3b341', route: ['wan', 'rtr', 'sw2', 'web'] },
  { name: 'ping', color: '#b8b6ac', route: ['rtr', 'sw1', 'tv'] },
  { name: 'NTP', color: '#56d4dd', route: ['nas', 'sw2', 'rtr', 'wan'] },
]
const VISITOR = { name: 'DHCP', color: '#5ec27f', route: ['you', 'net'] }
type Hop = (from: string, to: string) => string
type Flight = { id: number; name: string; color: string; route: string[]; at: number; ms: number }

const between = (min: number, max: number) => Math.round(min + Math.random() * (max - min))

function Traffic({ hop, linked, skip }: { hop: Hop; linked: boolean; skip?: string }) {
  const [flights, setFlights] = useState<Flight[]>([])
  const serial = useRef(0)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let timer = 0
    const send = () => {
      const pool = linked ? [...CONVERSATIONS, VISITOR, VISITOR] : CONVERSATIONS
      const talk = pool[between(0, pool.length - 1)]!
      // Half of them are replies, travelling the same cables the other way.
      const known = talk.route.filter((node) => node !== skip)
      const route = Math.random() < 0.5 ? known : [...known].reverse()
      const id = ++serial.current
      // A paused or hidden page must not queue up a burst for later.
      if (!document.hidden && !document.querySelector('.nv-paused'))
        setFlights((now) =>
          // One of each at a time: two of a kind on one cable read as a glitch.
          now.length < 4 && !now.some((f) => f.name === talk.name)
            ? [...now, { ...talk, route, id, at: 0, ms: between(650, 1350) }]
            : now,
        )
      timer = window.setTimeout(send, between(250, 1900))
    }
    timer = window.setTimeout(send, between(150, 600))
    return () => window.clearTimeout(timer)
  }, [linked, skip])

  const arrive = (id: number) =>
    setFlights((now) =>
      now.flatMap((f) => {
        if (f.id !== id) return [f]
        if (f.at + 2 >= f.route.length) return []
        return [{ ...f, at: f.at + 1, ms: between(650, 1350) }]
      }),
    )

  return flights.map((f) => (
    <g
      key={`${f.id}-${f.at}`}
      className="nv-pkt"
      style={{
        offsetPath: `path('${hop(f.route[f.at]!, f.route[f.at + 1]!)}')`,
        animationDuration: `${f.ms}ms`,
      }}
      onAnimationEnd={() => arrive(f.id)}
    >
      <circle r="9" fill={f.color} opacity="0.18" />
      <circle r="3.5" fill={f.color} />
      <text y="-11" textAnchor="middle" fontSize="10" fill={f.color} className="font-mono">
        {f.name}
      </text>
    </g>
  ))
}

const wideHop: Hop = (from, to) => {
  if (from === 'you') return 'M640 220 C452 220 374 220 374 319'
  if (to === 'you') return UPLINK
  if (from === 'net') from = 'sw2'
  if (to === 'net') to = 'sw2'
  const right = NODES[from]!.x < NODES[to]!.x ? 1 : -1
  return curve(
    { x: NODES[from]!.x + right * HALF_W, y: NODES[from]!.y },
    { x: NODES[to]!.x - right * HALF_W, y: NODES[to]!.y },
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
        <text
          x="45"
          y="19"
          fontSize="11.5"
          fontWeight="600"
          fill="var(--text-primary)"
          className="nv-name"
        >
          {node.label}
        </text>
        <text x="45" y="33" fontSize="10" fill="var(--text-muted)" className="nv-sub font-mono">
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
      <Traffic hop={wideHop} linked={linked} />
    </svg>
  )
}

const MINI: Record<string, { x: number; y: number }> = {
  rtr: { x: 170, y: 26 },
  sw1: { x: 82, y: 84 },
  sw2: { x: 258, y: 84 },
  pc: { x: 36, y: 158 },
  tv: { x: 112, y: 158 },
  nas: { x: 228, y: 158 },
  web: { x: 304, y: 158 },
}
const drop = (a: string, b: string) => {
  const p = MINI[a]!
  const q = MINI[b]!
  const m = (p.y + q.y) / 2
  return `M${p.x} ${p.y} C${p.x} ${m} ${q.x} ${m} ${q.x} ${q.y}`
}
const MINI_LINKS = ['rtr sw1', 'rtr sw2', 'sw1 pc', 'sw1 tv', 'sw2 nas', 'sw2 web'].map((pair) => {
  const [a, b] = pair.split(' ') as [string, string]
  return { pair, d: drop(a, b) }
})
const MINI_TRUNK = `M170 ${MINI.rtr!.y} L170 200`

// The phone draws no Internet box, and its free cable hangs from the router.
const phoneHop: Hop = (from, to) => {
  if (from === 'you') return 'M170 200 L170 26'
  if (to === 'you') return MINI_TRUNK
  const at = (id: string) => (id === 'net' ? 'rtr' : id)
  return drop(at(from), at(to))
}

/** The same network, stacked for a phone, with its free cable dropping into the panel below. */
function PhoneCanvas({ linked }: { linked: boolean }) {
  return (
    <svg
      viewBox="0 0 340 200"
      preserveAspectRatio="xMidYMax meet"
      role="img"
      aria-label="A running network of a router, two switches and four hosts, with one free cable leading to the sign-in panel"
      className="absolute inset-0 h-full w-full"
    >
      {MINI_LINKS.map((l) => (
        <path key={l.pair} d={l.d} fill="none" stroke="var(--bg-600)" strokeWidth="1.75" />
      ))}
      <path
        d={MINI_TRUNK}
        fill="none"
        stroke={linked ? 'var(--live)' : 'var(--text-muted)'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={linked ? undefined : '2 7'}
        className="transition-[stroke] duration-300"
      />
      <Traffic hop={phoneHop} linked={linked} skip="wan" />
      {Object.entries(MINI).map(([id, at], i) => {
        const node = NODES[id]!
        const meta = deviceMeta(node.type)
        const Icon = node.icon ?? meta.Icon
        return (
          <g key={id} transform={`translate(${at.x} ${at.y})`}>
            <g className="nv-node" style={{ animationDelay: `${i * 60}ms` }}>
              <rect x="-20" y="-20" width="40" height="40" rx="10" fill="var(--bg-800)" />
              <rect
                x="-20"
                y="-20"
                width="40"
                height="40"
                rx="10"
                fill={meta.color}
                fillOpacity="0.12"
                stroke={meta.color}
                strokeOpacity="0.45"
              />
              <Icon x={-10} y={-10} width={20} height={20} color={meta.color} aria-hidden="true" />
              <text
                y="33"
                textAnchor="middle"
                fontSize="10.5"
                fill="var(--text-secondary)"
                stroke="var(--bg-950)"
                strokeWidth="5"
                paintOrder="stroke"
                className="[@media(max-height:700px)]:hidden"
              >
                {node.label}
              </text>
            </g>
          </g>
        )
      })}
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
  // Traffic moves for as long as the page is open, so there has to be a way to stop it (WCAG 2.2.2).
  const [paused, setPaused] = useState(false)
  const emailField = useRef<HTMLInputElement>(null)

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
    if (fromUrl === 'google' || fromUrl === 'microsoft') {
      setError(`Signing in with ${fromUrl === 'google' ? 'Google' : 'Microsoft'} did not work. Please try again.`)
    }
  }, [])

  const devLogin = async () => {
    if (!email.trim()) {
      setError('Enter an email')
      emailField.current?.focus()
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
    'flex items-center justify-center gap-3 w-full h-11 tight:h-10 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-900)] text-sm font-medium text-[var(--text-primary)] transition-[background-color,border-color,transform] duration-200 hover:bg-[var(--bg-800)] hover:border-[var(--text-muted)] active:scale-[0.98]'

  const linked = /.+@.+\..+/.test(email.trim()) || busy

  return (
    <main
      id="main"
      tabIndex={-1}
      className={`nv-canvas h-full w-full overflow-y-auto bg-[var(--bg-950)] ${paused ? 'nv-paused' : ''}`}
    >
      <style>{`
        .nv-canvas { background-image: radial-gradient(var(--bg-700) 1px, transparent 1px); background-size: 22px 22px; }
        .nv-pkt { display: none; }
        /* Where the wide graph is scaled well below its drawn size, names grow and addresses go. */
        @media (min-width: 1024px) and (max-width: 1279px), (max-height: 500px) {
          .nv-canvas .nv-sub { display: none; }
          .nv-canvas .nv-name { font-size: 17px; translate: 0 8px; }
        }
        .nv-paused .nv-pkt { animation-play-state: paused; }
        @media (prefers-reduced-motion: reduce) { .nv-pause { display: none; } }
        @media (prefers-reduced-motion: no-preference) {
          .nv-pkt { display: inline; offset-rotate: 0deg; animation: nv-pkt 1s linear both; }
        }
        @media (prefers-reduced-motion: no-preference) {
          .nv-node { animation: nv-in 0.45s cubic-bezier(0.23, 1, 0.32, 1) both; }
        }
        @keyframes nv-in { from { opacity: 0; transform: translateY(6px); } }
        @keyframes nv-pkt { from { offset-distance: 0%; opacity: 0; } 15%, 85% { opacity: 1; } to { offset-distance: 100%; opacity: 0; } }
      `}</style>
      <div className="mx-auto flex min-h-full w-full max-w-[100rem] flex-col wide:grid wide:grid-cols-[minmax(0,1fr)_24rem] wide:grid-rows-[auto_1fr_auto] wide:px-10 wide:py-8 [@media(min-width:1024px)_and_(max-height:760px)]:py-3 [@media(max-height:560px)]:!grid-cols-[minmax(0,1fr)_20rem] [@media(max-height:560px)]:!px-5 [@media(max-height:560px)]:!py-3 3xl:max-w-[120rem] [@media(min-width:2400px)_and_(min-height:1200px)]:[zoom:1.4]">
        <header className="relative z-10 flex items-center gap-2.5 px-5 pt-5 tight:pt-2 wide:col-span-2 wide:p-0 [@media(max-height:560px)]:wide:col-span-1 [@media(max-height:560px)]:wide:col-start-1 [@media(max-height:560px)]:wide:row-start-1 [@media(max-height:560px)]:wide:self-start">
          <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-[var(--bg-800)] border border-[var(--border-strong)]">
            <Radio size={18} className="text-[var(--accent)]" />
          </div>
          <span className="text-base font-semibold text-[var(--text-primary)]">
            {appConfig.name}
          </span>
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-pressed={paused}
            aria-label="Pause the packet animation"
            className="nv-pause pressable flat:hidden phone:hidden ml-auto flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-800)] hover:text-[var(--text-primary)] pointer-coarse:h-11 pointer-coarse:w-11"
          >
            {paused ? <Play size={15} /> : <Pause size={15} />}
          </button>
        </header>

        <div className="relative hidden min-h-[22rem] wide:block flat:!hidden [@media(max-height:560px)]:min-h-[14rem] [@media(max-height:560px)]:wide:col-start-1 [@media(max-height:560px)]:wide:row-span-3 [@media(max-height:560px)]:wide:row-start-1">
          <NetworkCanvas linked={linked} />
        </div>

        {/* Phones: the graph takes whatever height the panel leaves, and gives way on very short screens. */}
        <div className="relative order-2 mx-4 mt-2 min-h-[12.5rem] flex-1 [@media(max-height:760px)]:min-h-[9rem] [@media(max-height:700px)]:min-h-[7rem] [@media(max-height:600px)]:hidden phone:hidden flat:hidden wide:hidden">
          <PhoneCanvas linked={linked} />
        </div>

        {/* The sign-in panel is drawn like a device on that canvas, with its port on the side the cable arrives from. */}
        <section className="relative order-3 flat:!mx-auto flat:!my-auto flat:!max-w-2xl flat:!col-span-2 flat:!col-start-1 flat:!row-span-1 flat:!row-start-2 flat:py-1 flat:px-3 phone:!my-auto phone:!grow-0 phone:px-3 phone:py-3 tight:!py-2 mx-auto flex w-full max-w-md flex-col [@media(max-height:600px)]:mt-5 [@media(max-height:600px)]:grow wide:order-none wide:my-6 wide:max-w-none wide:grow-0 wide:self-center [@media(max-height:760px)]:wide:my-1 [@media(max-height:560px)]:wide:col-start-2 [@media(max-height:560px)]:wide:row-span-3 [@media(max-height:560px)]:wide:row-start-1 [@media(max-height:560px)]:wide:!my-0">
          <span
            aria-hidden="true"
            className={`absolute left-1/2 top-0 z-10 h-3 w-3 -translate-x-1/2 -translate-y-1/2 [@media(max-height:600px)]:hidden wide:!block phone:hidden flat:!opacity-0 rounded-sm border-2 border-[var(--bg-950)] transition-colors duration-300 wide:left-0 wide:top-1/2 ${linked ? 'bg-[var(--live)]' : 'bg-[var(--text-muted)]'}`}
          />
          <div className="animate-rise grow overflow-hidden rounded-t-2xl flat:!rounded-lg flat:!border-b phone:rounded-lg phone:border-b wide:grow-0 border border-b-0 border-[var(--border-strong)] bg-[var(--bg-900)] shadow-2xl wide:rounded-lg wide:border-b">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--bg-800)] px-5 py-3 tight:px-3 tight:py-2">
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
            <div className="p-5 [@media(max-height:760px)]:py-3 tight:!px-3 tight:!py-2.5 flat:grid flat:grid-cols-2 flat:items-start flat:gap-x-3 flat:gap-y-2">
              {error && (
                <div
                  role="alert"
                  className="flat:col-span-2 mt-5 mb-3 flat:mb-0 tight:mt-0 tight:mb-2 tight:py-1.5 px-3 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-sm text-red-400"
                >
                  {error}
                </div>
              )}

              <div className="space-y-3 tight:space-y-2 empty:hidden flat:col-start-1 flat:row-start-1">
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
                    <div className="flex items-center gap-3 my-5 flat:hidden [@media(max-height:760px)]:my-2.5 tight:!my-1.5">
                      <div className="flex-1 h-px bg-[var(--border)]" />
                      <span className="text-xs text-[var(--text-muted)]">or local login</span>
                      <div className="flex-1 h-px bg-[var(--border)]" />
                    </div>
                  )}
                  <div className="space-y-3 tight:space-y-1.5 flat:col-start-2 flat:row-span-3 flat:row-start-1">
                    <label className="block text-xs text-[var(--text-secondary)]">
                      Email
                      <input
                        ref={emailField}
                        type="email"
                        name="email"
                        autoComplete="email"
                        spellCheck={false}
                        aria-invalid={error === 'Enter an email'}
                        className="input w-full mt-1.5 h-11 [@media(max-height:760px)]:h-9 pointer-coarse:!h-11 tight:!h-10 tight:!mt-1 text-sm pointer-coarse:!text-base"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && devLogin()}
                      />
                    </label>
                    <label className="block text-xs text-[var(--text-secondary)]">
                      Display name
                      <input
                        name="name"
                        autoComplete="name"
                        className="input w-full mt-1.5 h-11 [@media(max-height:760px)]:h-9 pointer-coarse:!h-11 tight:!h-10 tight:!mt-1 text-sm pointer-coarse:!text-base"
                        placeholder="Optional"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && devLogin()}
                      />
                    </label>
                    <button
                      onClick={devLogin}
                      disabled={busy}
                      className="btn-primary w-full justify-center h-11 tight:h-10"
                    >
                      <LogIn size={14} /> {busy ? 'Signing in…' : 'Continue'}
                    </button>
                  </div>
                </>
              )}

              <div className="flex items-center gap-3 my-5 flat:hidden [@media(max-height:760px)]:my-2.5">
                <div className="flex-1 h-px bg-[var(--border)]" />
                <span className="text-xs text-[var(--text-muted)]">or</span>
                <div className="flex-1 h-px bg-[var(--border)]" />
              </div>

              <button
                onClick={() => navigate('/')}
                className="group flex items-center justify-between w-full flat:col-start-1 flat:row-start-2 rounded-lg border border-dashed border-[var(--border-strong)] px-4 py-3 tight:py-1.5 text-left transition-[color,background-color,border-color,transform] duration-200 active:scale-[0.98] hover:border-[var(--accent)] hover:bg-[var(--bg-800)]"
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
              <p className="flat:col-span-2 flat:!mt-0 mt-4 tight:mt-1.5 text-center text-xs text-[var(--text-muted)] wide:hidden">
                Your topologies are private to your account.
              </p>
            </div>
          </div>
        </section>

        <footer className="order-1 flat:!hidden phone:sr-only px-5 pt-5 wide:order-none wide:col-span-2 wide:flex wide:items-end wide:justify-between wide:gap-4 wide:p-0 [@media(max-height:560px)]:!hidden">
          <h1 className="max-w-2xl text-[1.75rem] font-semibold leading-[1.12] tracking-tight text-[var(--text-primary)] [@media(max-height:760px)]:text-[1.375rem] wide:text-2xl xl:text-3xl [@media(max-height:760px)]:wide:!text-xl">
            Draw the network. Watch the packets move.
          </h1>
          <p className="hidden text-xs text-[var(--text-muted)] wide:block">
            Your topologies are private to your account.
          </p>
        </footer>
      </div>
    </main>
  )
}
