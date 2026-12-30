import { useState } from 'react'
import { Monitor, Network, Router, Server, ShieldCheck, type LucideIcon } from 'lucide-react'
import type { ChallengeInfo } from '../../lib/api/simulate.ts'

const DEVICE: Record<string, [LucideIcon, string]> = {
  router: [Router, '#58a6ff'],
  l3switch: [Router, '#58a6ff'],
  switch: [Network, 'var(--green)'],
  firewall: [ShieldCheck, 'var(--orange)'],
  server: [Server, 'var(--purple)'],
}

type Shape = NonNullable<ChallengeInfo['shape']>

/** The cables between the two devices of the failing goal, as points to draw along. */
function route({ edges, failing: [from, to] }: Shape): string[] {
  const queue = [[from]]
  const seen = new Set([from])
  while (queue.length) {
    const path = queue.shift()!
    const last = path[path.length - 1]
    if (last === to) return path
    for (const [a, b] of edges) {
      const next = a === last ? b : b === last ? a : null
      if (next && !seen.has(next)) {
        seen.add(next)
        queue.push([...path, next])
      }
    }
  }
  return []
}

export default function TicketDiagram({ shape: real }: { shape: Shape }) {
  // On a phone the devices move closer together, so icons and names stay readable.
  const [narrow] = useState(() => window.matchMedia('(max-width: 639px)').matches)
  const shape = narrow ? { ...real, nodes: real.nodes.map((n) => ({ ...n, x: n.x * 0.55 })) } : real
  const at = new Map(shape.nodes.map((n) => [n.id, n]))
  const xs = shape.nodes.map((n) => n.x)
  const ys = shape.nodes.map((n) => n.y)
  const [minX, minY] = [Math.min(...xs) - 70, Math.min(...ys) - 55]
  const way = route(shape)
    .map((id, i) => `${i ? 'L' : 'M'}${at.get(id)!.x} ${at.get(id)!.y}`)
    .join(' ')
  const target = at.get(shape.failing[1])!

  return (
    <svg
      viewBox={`${minX} ${minY} ${Math.max(...xs) + 70 - minX} ${Math.max(...ys) + 65 - minY}`}
      className="h-full w-full"
      role="img"
      aria-label={`${at.get(shape.failing[0])!.label} cannot reach ${target.label}`}
    >
      {shape.edges.map(([a, b]) => (
        <line key={a + b} x1={at.get(a)!.x} y1={at.get(a)!.y} x2={at.get(b)!.x} y2={at.get(b)!.y} stroke="var(--bg-600)" strokeWidth={3} />
      ))}
      <path d={way} fill="none" stroke="var(--accent)" strokeWidth={3} strokeDasharray="10 10" />
      {/* A request that keeps setting off and never arrives. */}
      <circle r={9} fill="var(--accent)" className="motion-reduce:hidden">
        <animateMotion path={way} dur="2.6s" repeatCount="indefinite" keyPoints="0;0.82" keyTimes="0;1" calcMode="linear" />
        <animate attributeName="opacity" values="1;1;0" keyTimes="0;0.85;1" dur="2.6s" repeatCount="indefinite" />
      </circle>
      {shape.nodes.map((n) => {
        const [Icon, color] = DEVICE[n.type] ?? [Monitor, 'var(--accent-2)']
        return (
          <g key={n.id}>
            <rect x={n.x - 30} y={n.y - 30} width={60} height={60} rx={12} fill="var(--bg-800)" stroke={color} strokeWidth={2} />
            <Icon x={n.x - 17} y={n.y - 17} width={34} height={34} color={color} />
            <text x={n.x} y={n.y + 52} textAnchor="middle" fill="var(--text-secondary)" fontSize={17} fontFamily="var(--font-mono, monospace)">
              {n.label}
            </text>
          </g>
        )
      })}
      <circle cx={target.x + 28} cy={target.y - 28} r={15} fill="var(--red)" />
      <path d={`M${target.x + 22} ${target.y - 34}l12 12m0 -12l-12 12`} stroke="var(--bg-950)" strokeWidth={4} strokeLinecap="round" />
    </svg>
  )
}
