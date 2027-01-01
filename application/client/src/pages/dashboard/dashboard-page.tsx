import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, Network, Calculator, ArrowUpRight, House, Trophy, Wrench } from 'lucide-react'
import { useAuth } from '../../context/auth-context.tsx'
import type { PacketStats, NetworkTopology } from '../../types/index.ts'
import { capture as captureApi, network as networkApi } from '../../lib/api/index.ts'
import { meta as deviceMeta } from '../network/device-catalog.tsx'
import { TUTORIAL_SEEN_KEY } from '../network/tutorial.tsx'
import { GettingStarted } from '../../components/getting-started.tsx'
import { Skeleton } from '../../components/skeleton.tsx'
import { useBoard } from '../../components/board/use-board.ts'
import Leaderboard from '../../components/board/leaderboard.tsx'
import TicketGrid from '../../components/board/ticket-grid.tsx'
import FeaturedTicket from '../../components/board/featured-ticket.tsx'

// three.js is fetched only after the visitor does something: on the first load the flat plan is enough, and building the
// scene there cost seconds of blocked main thread on a phone. A chunk that fails to load just leaves the plan.
const Network3DView = lazy(() =>
  import('../network/network-3d-view.tsx').catch(() => ({ default: () => <></> })),
)
const INTENT = ['pointerdown', 'pointermove', 'touchstart', 'touchmove', 'wheel', 'scroll', 'keydown'] as const

function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'))
  } catch {
    return false
  }
}

const PROTO_COLORS: Record<string, string> = {
  HTTP: '#5ec27f',
  DNS: '#58a6ff',
  TCP: '#a29f94',
  UDP: '#e0b040',
  ICMP: '#ef6b5f',
  ARP: '#bc8cff',
  TLS: '#ffa657',
}

const POLL_MS = 5000 // totals and protocol mix; the rate itself comes from the live stream
const HISTORY = 40 // seconds shown in the graph
const SMOOTH_WINDOW_MS = 2500
const SAMPLE_MS = 200 // spacing of the points on the graph
const AVERAGE_MS = 1000 // each point averages this much traffic before it
const DELAY = 600 // ms the graph runs behind the clock: one sample step plus the time packets need to arrive

/** The saved network drawn to scale from its own coordinates: the page shows what was built, not a count of it. */
function TopologyPlan({ topology }: { topology: NetworkTopology }) {
  const W = 640
  const H = 300
  const PAD = 34
  const plan = useMemo(() => {
    const xs = topology.nodes.map((n) => n.position.x)
    const ys = topology.nodes.map((n) => n.position.y)
    const minX = Math.min(...xs)
    const minY = Math.min(...ys)
    const spanX = Math.max(1, Math.max(...xs) - minX)
    const spanY = Math.max(1, Math.max(...ys) - minY)
    const scale = Math.min((W - PAD * 2) / spanX, (H - PAD * 2) / spanY)
    const offX = (W - spanX * scale) / 2
    const offY = (H - spanY * scale) / 2
    const at = new Map(
      topology.nodes.map((n) => [
        n.id,
        { x: offX + (n.position.x - minX) * scale, y: offY + (n.position.y - minY) * scale },
      ]),
    )
    return at
  }, [topology])

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Plan of ${topology.name}: ${topology.nodes.length} devices, ${topology.edges.length} links`}
      className="h-full w-full"
    >
      {topology.edges.map((e) => {
        const a = plan.get(e.source)
        const b = plan.get(e.target)
        if (!a || !b) return null
        return (
          <line
            key={e.id}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke="var(--text-muted)"
            strokeOpacity={e.config.status === 'down' ? 0.25 : 0.7}
            strokeDasharray={e.config.status === 'down' ? '3 4' : undefined}
          />
        )
      })}
      {topology.nodes.map((n) => {
        const p = plan.get(n.id)!
        const m = deviceMeta(n.type)
        return (
          <g key={n.id} transform={`translate(${p.x} ${p.y})`}>
            <rect
              x={-5}
              y={-5}
              width={10}
              height={10}
              rx={2}
              fill="var(--bg-950)"
              stroke={m.color}
              strokeWidth={1.5}
            />
            <text
              y={19}
              textAnchor="middle"
              fontSize={8.5}
              fontFamily="JetBrains Mono, monospace"
              fill="var(--text-secondary)"
              stroke="var(--bg-900)"
              strokeWidth={3}
              paintOrder="stroke"
            >
              {n.config.hostname ?? n.label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

/**
 * Packets per second over the last HISTORY seconds. Every point is the average of the previous second, taken every
 * SAMPLE_MS on a fixed clock grid: a point never changes once it is drawn, a new one appears five times a second
 * instead of once per second, and the line scrolls left at a steady speed. The first versions cut one-second buckets
 * (re-sorted on every frame, then once per second) and the line either wobbled or visibly stepped.
 * The right edge runs DELAY behind the clock so the newest point already has all its packets.
 */
function LiveGraph({ arrivals, now }: { arrivals: { t: number; n: number }[]; now: number }) {
  const W = 320
  const H = 56
  const WINDOW = HISTORY * 1000
  const view = now - DELAY
  const end = Math.floor(view / SAMPLE_MS) * SAMPLE_MS
  const start = view - WINDOW
  const points: { x: number; v: number }[] = []
  // one sample past the right edge, so the line is interpolated between two finished samples instead of ending in a guess
  for (let t = end - WINDOW - SAMPLE_MS; t <= end + SAMPLE_MS; t += SAMPLE_MS) {
    let n = 0
    for (const a of arrivals) if (a.t > t - AVERAGE_MS && a.t <= t) n += a.n
    points.push({ x: ((t - start) / WINDOW) * W, v: n / (AVERAGE_MS / 1000) })
  }

  // Scale follows the peak with a delay (up quickly, down slowly) so one big moment leaving does not rescale everything.
  const scale = useRef(10)
  const peak = Math.max(10, ...points.map((p) => p.v))
  scale.current += (peak - scale.current) * (peak > scale.current ? 0.3 : 0.03)
  const max = scale.current

  const y = (v: number) => H - 4 - (v / max) * (H - 10)
  let d = `M ${points[0].x.toFixed(1)} ${y(points[0].v).toFixed(1)}`
  for (let i = 1; i < points.length; i += 1) {
    const cx = (points[i - 1].x + points[i].x) / 2
    d += ` C ${cx.toFixed(1)} ${y(points[i - 1].v).toFixed(1)}, ${cx.toFixed(1)} ${y(points[i].v).toFixed(1)}, ${points[i].x.toFixed(1)} ${y(points[i].v).toFixed(1)}`
  }
  const area = `${d} L ${points[points.length - 1].x.toFixed(1)} ${H} L ${points[0].x.toFixed(1)} ${H} Z`
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-14 w-full overflow-hidden"
      aria-hidden="true"
      preserveAspectRatio="none"
    >
      <path d={area} fill="var(--accent)" fillOpacity={0.1} />
      <path
        d={d}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

function Readout({
  label,
  value,
  loading,
}: {
  label: string
  value: string | number
  loading?: boolean
}) {
  return (
    <div>
      <dt className="font-mono text-xs text-[var(--text-muted)]">{label}</dt>
      <dd className="mt-0.5 font-mono text-lg tabular-nums leading-none text-[var(--text-primary)]">
        {loading ? <Skeleton className="h-[18px] w-10" /> : value}
      </dd>
    </div>
  )
}

function greetingFor(hour: number): string {
  if (hour < 5) return 'Still up'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

const AUTOSAVE_KEY = 'netviz.topology.autosave.v2'

/** Anonymous visitors keep their work in this browser (see the builder's save logic), so the plan shows that. */
function readLocalNetwork(): NetworkTopology | null {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY)
    if (!raw) return null
    const t = JSON.parse(raw) as Partial<NetworkTopology>
    if (!t.nodes?.length) return null
    return { name: 'Your network', description: 'Saved in this browser', ...t } as NetworkTopology
  } catch {
    return null
  }
}

const TOOLS = [
  { to: '/network', name: 'Network builder', hint: 'Topology, VLANs, routes, ACLs', Icon: Network },
  { to: '/packets', name: 'Packet capture', hint: 'Protocol tree and hex dump', Icon: Activity },
  { to: '/cidr', name: 'CIDR calculator', hint: 'Subnets, supernets, ranges', Icon: Calculator },
]

/** Live rate and protocol mix. It redraws about 12 times a second, so it keeps that state to itself. */
function LiveTraffic({ stats }: { stats: PacketStats | null }) {
  const arrivals = useRef<{ t: number; n: number }[]>([])
  const [tick, setTick] = useState(() => Date.now())
  const [live, setLive] = useState(false)
  const [rate, setRate] = useState(0)

  useEffect(() => {
    // The live feed the capture page uses: every batch of new packets is one arrival. The first message is the
    // backlog already in the buffer, so it is not counted as traffic happening now.
    const es = new EventSource('/api/packets/stream?summary=1')
    let first = true
    es.onopen = () =>  setLive(true)
    es.onerror = () =>  setLive(false)
    es.onmessage = (ev) => {
      if (first) {
        first = false
        return
      }
      try {
        const batch = JSON.parse(ev.data) as unknown[]
        arrivals.current.push({ t: Date.now(), n: batch.length })
      } catch {
        /* a malformed frame is skipped */
      }
    }

    // ~12 frames a second: slide the graph window and ease the number toward the recent average
    let shown = 0
    const frame = setInterval(() => {
      if (document.hidden) return
      const t = Date.now()
      const keep = t - (HISTORY + 2) * 1000
      while (arrivals.current.length && arrivals.current[0].t < keep) arrivals.current.shift()
      let n = 0
      for (const a of arrivals.current) if (a.t > t - SMOOTH_WINDOW_MS) n += a.n
      const target = n / (SMOOTH_WINDOW_MS / 1000)
      shown += (target - shown) * 0.25
      setTick(t)
      setRate(shown)
    }, 80)

    return () => {
      clearInterval(frame)
      es.close()
    }
  }, [])

  const protocols = stats
    ? Object.entries(stats.byProtocol)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
    : []

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--bg-900)] p-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-1.5 font-mono text-xs text-[var(--text-muted)]">
            On the wire
            <span
              className="h-[6px] w-[6px] rounded-[1px]"
              style={{
                background: live ? 'var(--green)' : 'var(--bg-600)',
                animation: live ? 'live-pulse 2.4s ease-in-out infinite' : undefined,
              }}
              title={live ? 'Live' : 'Not connected'}
            />
          </h2>
          <p className="mt-1 font-mono text-2xl leading-none tabular-nums text-[var(--text-primary)]">
            {live ? rate.toFixed(1) : '–'}
            <span className="ml-1 text-xs text-[var(--text-muted)]">pkt/s</span>
          </p>
        </div>
        <p className="text-right font-mono text-xs text-[var(--text-muted)]">
          {stats ? `${stats.total.toLocaleString()} captured` : ''}
        </p>
      </div>
      <div className="mt-3">
        <LiveGraph arrivals={arrivals.current} now={tick} />
      </div>
      {/* The protocol mix arrives late; its room is held from the start. */}
      <div className="min-h-[5.75rem]">
      {protocols.length > 0 && stats && (
        <>
          <div
            className="mt-4 flex h-2 overflow-hidden rounded-[2px] bg-[var(--bg-800)]"
            aria-hidden="true"
          >
            {protocols.map(([proto, count]) => (
              <div
                key={proto}
                style={{
                  width: `${(count / stats.total) * 100}%`,
                  background: PROTO_COLORS[proto] ?? '#8a887e',
                }}
              />
            ))}
          </div>
          <ul className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1">
            {protocols.map(([proto, count]) => (
              <li
                key={proto}
                className="flex items-center justify-between font-mono text-xs"
              >
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span
                    className="h-[7px] w-[7px] rounded-[1px]"
                    style={{ background: PROTO_COLORS[proto] ?? '#8a887e' }}
                  />
                  {proto}
                </span>
                <span className="tabular-nums text-[var(--text-muted)]">
                  {((count / stats.total) * 100).toFixed(0)}%
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      </div>
    </section>
  )
}

/** The saved network as a flat plan first, in 3D from the visitor's first move while the card is on screen. */
function NetworkPreview({ topology }: { topology: NetworkTopology }) {
  const card = useRef<HTMLDivElement>(null)
  const [wanted, setWanted] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let moved = false
    let visible = false
    const decide = () => {
      if (moved && visible && hasWebGL()) setWanted(true)
      if (moved && visible) stop()
    }
    let quiet: number | undefined
    const start = () => {
      moved = true
      decide()
    }
    // A touch or wheel is usually the start of a scroll, and building the scene then would freeze it: wait until
    // scrolling has stopped. A mouse or a key cannot be interrupted that way, so those start at once.
    const onIntent = (e: Event) => {
      if (e instanceof KeyboardEvent || (e instanceof PointerEvent && e.pointerType === 'mouse')) return start()
      window.clearTimeout(quiet)
      quiet = window.setTimeout(start, 500)
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      decide()
    })
    const stop = () => {
      window.clearTimeout(quiet)
      observer.disconnect()
      INTENT.forEach((type) => window.removeEventListener(type, onIntent, true))
    }
    if (card.current) observer.observe(card.current)
    INTENT.forEach((type) => window.addEventListener(type, onIntent, { capture: true, passive: true }))
    return stop
  }, [])

  return (
    <div ref={card} className="absolute inset-0">
      <div
        aria-hidden={ready}
        className={`absolute inset-0 transition-opacity duration-300 ease-out motion-reduce:transition-none ${ready ? 'pointer-events-none opacity-0' : ''}`}
      >
        <TopologyPlan topology={topology} />
      </div>
      {wanted && (
        <div
          className={`absolute inset-0 transition-opacity duration-300 ease-out motion-reduce:transition-none ${ready ? '' : 'opacity-0'}`}
        >
          <Suspense fallback={null}>
            <Network3DView
              nodes={topology.nodes}
              edges={topology.edges}
              power={null}
              preview
              onReady={() => setReady(true)}
            />
          </Suspense>
        </div>
      )}
    </div>
  )
}

export default function DashboardPage() {
  const [stats, setStats] = useState<PacketStats | null>(null)
  const [topology, setTopology] = useState<NetworkTopology | null>(null)
  const [reachable, setReachable] = useState<boolean | null>(null)
  const [topologySettled, setTopologySettled] = useState(false)
  const { user, loading: identifying } = useAuth()
  const { tickets, board, failed: boardFailed, reload } = useBoard()
  const [local] = useState(readLocalNetwork)
  const shown = identifying ? null : !user && local ? local : topology
  const tourSeen = (() => {
    try {
      return localStorage.getItem(TUTORIAL_SEEN_KEY) !== null
    } catch {
      return false
    }
  })()
  const firstName = user?.name?.trim().split(/\s+/)[0]
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    const poll = () =>
      captureApi
        .get()
        .then((r) => {
          if (!alive.current) return
          setStats(r.data.stats)
          setReachable(true)
        })
        .catch(() => alive.current && setReachable(false))
    // The simulator only produces traffic while a capture is running, so the overview starts one if nobody has:
    // otherwise the rate would sit at zero until the capture page was opened.
    captureApi
      .get()
      .then((r) => (r.data.capturing ? undefined : captureApi.start()))
      .catch(() => {})
    poll()
    const t = setInterval(poll, POLL_MS)
    networkApi
      .getDefault()
      .then((r) => alive.current && setTopology(r.data))
      .catch(() => {})
      .finally(() => alive.current && setTopologySettled(true))

    return () => {
      alive.current = false
      clearInterval(t)
    }
  }, [])

  const firewallRules = shown
    ? shown.nodes.reduce((sum, n) => sum + (n.config.firewallRules?.length ?? 0), 0)
    : '–'

  const now = new Date()
  const today = now.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  return (
    <div className="h-full overflow-y-auto">
      <div className="stagger mx-auto flex max-w-[1240px] flex-col gap-6 p-4 sm:p-8 3xl:min-h-full 3xl:max-w-none 3xl:px-12">
        <header className="flex flex-col gap-1.5">
          {/* One line at every width: a wrap here, when the status text changes, would move the whole page. */}
          <div className="flex items-center justify-between gap-2 font-mono text-xs text-[var(--text-muted)]">
            <span className="min-w-0 truncate">
              {!user && <span className="max-sm:hidden">{greetingFor(now.getHours())} · </span>}
              {today}
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span
                className="h-[7px] w-[7px] rounded-[2px]"
                style={{
                  background:
                    reachable === false
                      ? 'var(--red)'
                      : reachable
                        ? 'var(--green)'
                        : 'var(--bg-600)',
                }}
              />
              {reachable !== null && <span className="max-sm:sr-only">backend </span>}
              {reachable === false ? 'unreachable' : reachable ? 'connected' : 'connecting'}
            </span>
          </div>
          {/* Both states hold the same three rows, so nothing below moves when the session answer arrives. */}
          <h1 className="min-h-[4.4rem] text-[1.75rem] font-semibold leading-tight tracking-tight text-[var(--text-primary)] sm:min-h-[2.7rem] sm:text-[2.125rem]">
            {identifying ? (
              <Skeleton className="h-8 w-80 max-w-full" />
            ) : user ? (
              <>
                {greetingFor(now.getHours())}
                {firstName ? (
                  <>
                    , <span className="text-[var(--accent)]">{firstName}</span>
                  </>
                ) : (
                  ''
                )}
                .
              </>
            ) : (
              // Search engines read this H1 for the root URL; a time-of-day greeting says nothing about the product.
              'NetViz, an online network planner and visualizer'
            )}
          </h1>
          <div className="flex min-h-[2.75rem] flex-wrap content-start items-center gap-x-2 gap-y-1 text-[0.75rem] text-[var(--text-muted)] sm:min-h-6">
            {identifying ? (
              <Skeleton className="h-4 w-64" />
            ) : user ? (
              'Your networks and repair times are kept on your account.'
            ) : (
              <>
                Networks you build stay in this browser.
                <Link to="/login" className="text-[var(--accent)] underline-offset-2 hover:underline">
                  Sign in to keep them on an account
                </Link>
              </>
            )}
          </div>
        </header>

        <section aria-labelledby="fix-heading">
          <div className="mb-3 flex items-end justify-between gap-3">
            <div>
              <h2 id="fix-heading" className="flex items-center gap-2 text-[1.125rem] font-semibold text-[var(--text-primary)]">
                <Wrench size={18} className="text-[var(--accent)]" aria-hidden="true" /> Fix a network
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">Each one has one fault. Your first fix is timed.</p>
            </div>
            <Link to="/leaderboard" className="btn-ghost shrink-0">
              <Trophy size={13} aria-hidden="true" /> Leaderboard
            </Link>
          </div>
          <div className="grid gap-3 lg:grid-cols-12">
            <div className="lg:col-span-8 3xl:col-span-9">
              <FeaturedTicket tickets={tickets} board={board} />
            </div>
            <aside aria-labelledby="board-heading" className="rounded-xl border border-[var(--border)] bg-[var(--bg-900)] p-4 lg:col-span-4 3xl:col-span-3">
              <h3 id="board-heading" className="mb-2 flex items-center gap-2 text-[0.875rem] font-semibold text-[var(--text-primary)]">
                <Trophy size={16} className="text-[var(--accent)]" aria-hidden="true" /> Fastest repairs
              </h3>
              {boardFailed ? (
                <p role="alert" className="text-xs text-[var(--red)]">The leaderboard could not be loaded.</p>
              ) : (
                <Leaderboard tickets={tickets} board={board} onChange={reload} rows={8} />
              )}
            </aside>
          </div>
          <div className="mt-3">
            <TicketGrid tickets={tickets} board={board} limit={6} />
          </div>
        </section>

        <GettingStarted tourSeen={tourSeen} builtOwn={local !== null} />

        <div className="grid gap-6 lg:grid-cols-12 3xl:flex-1">
          <section className="flex flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-900)] lg:col-span-7 3xl:col-span-9">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5">
              <div className="min-w-0">
                <p className="font-mono text-xs text-[var(--text-muted)]">
                  {identifying ? 'Your network' : !user && local ? 'Pick up where you left off' : 'Sample network'}
                </p>
                <h2 className="truncate text-[0.8125rem] font-semibold text-[var(--text-primary)]">
                  {shown?.name ?? 'Network'}
                </h2>
              </div>
              <Link
                to="/network"
                className="flex min-h-8 pointer-coarse:min-h-10 shrink-0 items-center gap-1 rounded-[4px] border border-[var(--border-strong)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                Open builder <ArrowUpRight size={12} />
              </Link>
            </div>
            <div
              className="relative aspect-[640/320] max-sm:aspect-[4/3] w-full flex-1 3xl:aspect-auto 3xl:min-h-[520px]"
              style={{
                backgroundImage: 'radial-gradient(#2a302b 1px, transparent 1px)',
                backgroundSize: '20px 20px',
              }}
            >
              {shown && shown.nodes.length > 0 ? (
                <NetworkPreview topology={shown} />
              ) : !topologySettled ? (
                <Skeleton className="h-full w-full rounded-none" />
              ) : (
                <p className="p-4 text-xs text-[var(--text-muted)]">
                  Nothing drawn yet. Open the builder and drop a device.
                </p>
              )}
            </div>
            <dl className="grid grid-cols-3 gap-4 border-t border-[var(--border)] px-4 py-3">
              <Readout
                label="Devices"
                loading={!topologySettled}
                value={shown?.nodes.length ?? '–'}
              />
              <Readout
                label="Links"
                loading={!topologySettled}
                // Wi-Fi associations are derived by the builder, not cables someone drew, and only some copies carry them.
                value={
                  shown?.edges.filter(
                    (e) => e.config?.medium !== 'wireless' && !e.id.startsWith('wifi-'),
                  ).length ?? '–'
                }
              />
              <Readout label="ACL rules" loading={!topologySettled} value={firewallRules} />
            </dl>
          </section>

          <div className="flex flex-col gap-6 lg:col-span-5 3xl:col-span-3">
            <Link
              to="/my-network"
              className="group flex items-center gap-3 rounded-lg border border-[var(--accent-2)]/40 bg-[var(--bg-900)] p-4 transition-colors hover:border-[var(--accent-2)]"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-[6px] bg-[var(--accent-2)]/15 text-[var(--accent-2)]">
                <House size={20} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[0.875rem] font-semibold text-[var(--text-primary)]">Draw your home network</span>
                <span className="block text-xs text-[var(--text-secondary)]">Run one line and see your devices, their names and what they hang on.</span>
              </span>
              <ArrowUpRight size={15} className="shrink-0 text-[var(--accent-2)]" />
            </Link>

            <LiveTraffic stats={stats} />

            <nav aria-label="Tools" className="grid gap-2">
              <p className="font-mono text-xs text-[var(--text-muted)]">Start something</p>
              {TOOLS.map(({ to, name, hint, Icon }) => (
                <Link
                  key={to}
                  to={to}
                  className="group flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-900)] px-3.5 py-3 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-800)]"
                >
                  <Icon size={16} className="shrink-0 text-[var(--accent)]" strokeWidth={1.75} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.8125rem] font-medium text-[var(--text-primary)]">
                      {name}
                    </span>
                    <span className="block truncate text-xs text-[var(--text-muted)]">{hint}</span>
                  </span>
                  <ArrowUpRight
                    size={14}
                    className="shrink-0 text-[var(--text-muted)] transition-colors group-hover:text-[var(--accent)]"
                  />
                </Link>
              ))}
            </nav>
          </div>
        </div>
      </div>
    </div>
  )
}
