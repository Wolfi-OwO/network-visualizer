import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, House, Monitor, Network, RefreshCw, Router } from 'lucide-react'
import type { NetworkEdge, NetworkTopology } from '../../types/index.ts'
import { Skeleton } from '../../components/skeleton.tsx'
import { meta as deviceMeta } from '../network/device-catalog.tsx'
import { isPowerType } from '../network/power-types.ts'
import { labelRect, layoutPlan, PLAN_FONT } from '../network/plan-layout.ts'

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

const DATA = '#58a6ff'
const POWER = '#b98a3c'
const DOWN = 'var(--red)'

type LinkKind = 'data' | 'wireless' | 'power'

function classify(topology: NetworkTopology): (e: NetworkEdge) => LinkKind {
  const powered = new Set(topology.nodes.filter((n) => isPowerType(n.type)).map((n) => n.id))
  return (e) => {
    if (e.config?.medium === 'power' || powered.has(e.source) || powered.has(e.target)) return 'power'
    // Wi-Fi associations are derived by the builder, not cables someone drew, and only some copies carry them.
    return e.config?.medium === 'wireless' || e.id.startsWith('wifi-') ? 'wireless' : 'data'
  }
}

/** The saved network drawn from its own coordinates and fitted to the card, whatever shape the card has. */
function TopologyPlan({ topology }: { topology: NetworkTopology }) {
  const box = useRef<HTMLDivElement>(null)
  const [{ w, h }, setSize] = useState({ w: 0, h: 0 })

  // Measured before the first paint, so the plan never shows at a wrong size.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const links = useMemo(() => {
    const kind = classify(topology)
    const order: Record<LinkKind, number> = { power: 0, wireless: 1, data: 2 }
    // Data links last: they are drawn over the power cables.
    return topology.edges
      .map((edge) => ({ edge, kind: kind(edge), down: edge.config?.status === 'down' }))
      .sort((a, b) => order[a.kind] - order[b.kind])
  }, [topology])

  const plan = useMemo(() => {
    const weight = new Map<string, number>()
    for (const { edge, kind } of links)
      for (const id of [edge.source, edge.target])
        weight.set(id, (weight.get(id) ?? 0) + (kind === 'power' ? 0.2 : 1))
    return layoutPlan(
      topology.nodes.map((n) => ({
        id: n.id,
        name: n.config?.hostname ?? n.label,
        x: n.position.x,
        y: n.position.y,
        weight: weight.get(n.id) ?? 0,
      })),
      w,
      h,
    )
  }, [topology, links, w, h])

  const { at, size, labels } = plan
  const dense = size < 20
  return (
    <div ref={box} className="absolute inset-0">
      {w > 0 && (
        <svg
          viewBox={`0 0 ${w} ${h}`}
          role="img"
          aria-label={`Plan of ${topology.name}: ${topology.nodes.length} devices, ${topology.edges.length} links`}
          className="block h-full w-full"
        >
          {links.map(({ edge, kind, down }) => {
            const a = at.get(edge.source)
            const b = at.get(edge.target)
            if (!a || !b) return null
            return (
              <line
                key={edge.id}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={down ? DOWN : kind === 'power' ? POWER : DATA}
                strokeWidth={kind === 'power' ? 1 : dense ? 1.5 : 2}
                strokeDasharray={down ? '5 4' : kind === 'wireless' ? '2 4' : undefined}
              />
            )
          })}
          {topology.nodes.map((n) => {
            const p = at.get(n.id)
            if (!p) return null
            const { color, Icon } = deviceMeta(n.type)
            return (
              <g key={n.id} transform={`translate(${p.x} ${p.y})`}>
                <rect
                  x={-size / 2}
                  y={-size / 2}
                  width={size}
                  height={size}
                  rx={Math.max(2, size * 0.2)}
                  fill={dense ? color : 'var(--bg-950)'}
                  stroke={dense ? 'var(--bg-800)' : color}
                  strokeWidth={1.5}
                />
                {!dense && (
                  <Icon
                    x={-size * 0.29}
                    y={-size * 0.29}
                    width={size * 0.58}
                    height={size * 0.58}
                    color={color}
                    aria-hidden="true"
                  />
                )}
              </g>
            )
          })}
          {labels.map((l) => {
            const r = labelRect(l)
            return (
              <g key={l.id}>
                {/* A solid plate, not a text halo: a halo leaves the cables visible in the gaps between words. */}
                <rect
                  x={r.x0}
                  y={r.y0}
                  width={r.x1 - r.x0}
                  height={r.y1 - r.y0}
                  rx={2}
                  fill="var(--bg-800)"
                />
                <text
                  x={l.x}
                  y={l.y}
                  textAnchor={l.anchor}
                  fontSize={PLAN_FONT}
                  fontFamily="JetBrains Mono, monospace"
                  fill="var(--text-primary)"
                >
                  {l.text}
                </text>
              </g>
            )
          })}
        </svg>
      )}
    </div>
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

/** A figure that doubles as the legend of the drawing above it when it has a line colour. */
function Figure({ label, value, line, loading }: { label: string; value: number; line?: string; loading: boolean }) {
  return (
    <div>
      <dt className="flex items-center gap-2 whitespace-nowrap text-xs text-[var(--text-secondary)]">
        {line && <span aria-hidden="true" className="h-[3px] w-4 shrink-0 rounded-full" style={{ background: line }} />}
        {label}
      </dt>
      <dd className="mt-1 font-mono text-lg leading-none tabular-nums text-[var(--text-primary)]">
        {loading ? <Skeleton className="h-[18px] w-10" /> : value}
      </dd>
    </div>
  )
}

/** What a first drawing looks like, in the same markers and lines the plan uses. */
function FirstSketch() {
  const devices = [
    { Icon: Monitor, type: 'pc', x: 32 },
    { Icon: Router, type: 'router', x: 140 },
    { Icon: Monitor, type: 'pc', x: 248 },
  ]
  return (
    <svg viewBox="0 0 280 64" width={280} height={64} aria-hidden="true" className="max-w-full">
      <path d="M52 32H120M160 32H228" stroke={DATA} strokeWidth={2} strokeDasharray="5 5" />
      {devices.map(({ Icon, type, x }) => {
        const { color } = deviceMeta(type)
        return (
          <g key={x} transform={`translate(${x} 32)`}>
            <rect x={-20} y={-20} width={40} height={40} rx={8} fill="var(--bg-950)" stroke={color} strokeWidth={1.5} />
            <Icon x={-11} y={-11} width={22} height={22} color={color} />
          </g>
        )
      })}
    </svg>
  )
}

function Message({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <>
      <h3 className="mt-4 text-[0.9375rem] font-semibold text-[var(--text-primary)]">{title}</h3>
      <p className="mt-1 max-w-[40ch] text-balance text-[0.8125rem] leading-relaxed text-[var(--text-secondary)]">{text}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>
    </>
  )
}

const SOURCE = {
  browser: 'Pick up where you left off',
  account: 'Saved on your account',
  sample: 'Sample network to explore',
}

/** The network card on the home page. `network` is null while it loads and when it could not be loaded. */
export default function NetworkCard({
  network,
  source,
  loading,
  onRetry,
}: {
  network: NetworkTopology | null
  source: keyof typeof SOURCE
  loading: boolean
  onRetry: () => void
}) {
  const drawn = network !== null && network.nodes.length > 0
  const count = useMemo(() => {
    const total = { data: 0, wireless: 0, power: 0 }
    if (network) {
      const kind = classify(network)
      for (const e of network.edges) total[kind(e)] += 1
    }
    return total
  }, [network])
  const rules = network?.nodes.reduce((sum, n) => sum + (n.config?.firewallRules?.length ?? 0), 0) ?? 0

  return (
    <section
      aria-labelledby="network-heading"
      className="flex flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-900)] lg:col-span-7 3xl:col-span-9"
    >
      <div className="flex min-h-16 items-center justify-between gap-4 border-b border-[var(--border)] px-4 py-3">
        <div className="min-w-0">
          <h2 id="network-heading" className="line-clamp-2 break-words text-base font-semibold leading-snug text-[var(--text-primary)]">
            {loading ? (
              <>
                {/* The skeleton is hidden from screen readers, and this heading names the whole card. */}
                <span className="sr-only">Loading your network…</span>
                <Skeleton className="my-0.5 h-4 w-36" />
              </>
            ) : (
              (network?.name ?? 'Your network')
            )}
          </h2>
          {loading ? (
            <Skeleton className="mt-1.5 h-3 w-48" />
          ) : (
            drawn && <p className="text-xs text-[var(--text-secondary)]">{SOURCE[source]}</p>
          )}
        </div>
        {(loading || drawn) && (
          <Link to="/network" className="btn-primary min-h-8 shrink-0 pointer-coarse:min-h-10">
            Open builder <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        )}
      </div>

      {/* Beside the right column the drawing takes whatever height is left, so the card never ends in an empty block. */}
      <div
        className="relative aspect-[4/3] w-full bg-[var(--bg-800)] sm:aspect-[2/1] lg:aspect-auto lg:min-h-[360px] lg:flex-1 3xl:min-h-[520px]"
        style={{
          backgroundImage: 'radial-gradient(var(--bg-600) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      >
        {drawn ? (
          <NetworkPreview topology={network} />
        ) : loading ? (
          <Skeleton className="h-full w-full rounded-none" />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[var(--bg-800)] p-4 text-center">
            {network ? (
              <>
                <FirstSketch />
                <Message title="Nothing drawn yet" text="Place a router and two PCs, connect them and send a ping across.">
                  <Link to="/network" className="btn-primary min-h-8 pointer-coarse:min-h-10">
                    <Network size={14} aria-hidden="true" /> Start drawing
                  </Link>
                  <Link to="/my-network" className="btn-ghost min-h-8 pointer-coarse:min-h-10">
                    <House size={14} aria-hidden="true" /> Draw your home network
                  </Link>
                </Message>
              </>
            ) : (
              <div role="alert">
                <Message title="The network could not be loaded" text="The server did not answer. Check your connection and try again.">
                  <button type="button" onClick={onRetry} className="btn-primary min-h-8 pointer-coarse:min-h-10">
                    <RefreshCw size={14} aria-hidden="true" /> Try again
                  </button>
                </Message>
              </div>
            )}
          </div>
        )}
      </div>

      {(loading || drawn) && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-3 border-t border-[var(--border)] px-4 py-3 sm:grid-cols-[repeat(4,auto)]">
          <Figure label="Devices" value={network?.nodes.length ?? 0} loading={loading} />
          <Figure label="Data links" value={count.data} line={DATA} loading={loading} />
          <Figure label="Power cables" value={count.power} line={POWER} loading={loading} />
          <Figure label="ACL rules" value={rules} loading={loading} />
        </dl>
      )}
    </section>
  )
}
