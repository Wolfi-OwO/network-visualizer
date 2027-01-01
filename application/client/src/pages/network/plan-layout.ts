/**
 * The flat plan on the home page's network card: where its markers and names go. Kept apart from the camera code in
 * `preview-fit.ts`, because the plan is part of the first paint and the camera is only needed once 3D starts.
 */

interface Spot {
  id: string
  x: number
  y: number
}

export interface PlanLabel {
  id: string
  text: string
  x: number
  y: number
  anchor: 'start' | 'middle' | 'end'
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Distance from each point to the one closest to it; `fallback` when it is alone. */
export function nearestNeighbours(points: { x: number; y: number }[], fallback: number): number[] {
  return points.map((p, i) => {
    let best = Infinity
    points.forEach((q, j) => {
      if (i !== j) best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y))
    })
    return Number.isFinite(best) ? best : fallback
  })
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0

export const PLAN_FONT = 11
// JetBrains Mono sets every character 0.6 em wide, so a name can be measured without touching the DOM.
const CHAR = PLAN_FONT * 0.6
const MAX_CHARS = 18
/** The diagram is a schematic, so one axis may be drawn longer than the other to use the card, but not grotesquely. */
const MAX_STRETCH = 1.45

interface Rect {
  x0: number
  y0: number
  x1: number
  y1: number
}
const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0

export function shortName(text: string): string {
  return text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS - 1)}…` : text
}

/** Places a network of any size in a `width` x `height` box: marker size, positions, and only the names that fit. */
export function layoutPlan(
  nodes: { id: string; name: string; x: number; y: number; weight: number }[],
  width: number,
  height: number,
): { at: Map<string, Spot>; size: number; labels: PlanLabel[] } {
  const at = new Map<string, Spot>()
  if (nodes.length === 0 || width <= 0 || height <= 0) return { at, size: 0, labels: [] }
  const xs = nodes.map((n) => n.x)
  const ys = nodes.map((n) => n.y)
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  const spanX = Math.max(...xs) - minX
  const spanY = Math.max(...ys) - minY
  // A small network gets names under its outer markers, so it needs the wider margin; a dense one wants the room.
  const pad = Math.min(nodes.length > 30 ? 20 : 52, width * 0.16, height * 0.2)
  let sx = spanX > 0 ? (width - pad * 2) / spanX : Infinity
  let sy = spanY > 0 ? (height - pad * 2) / spanY : Infinity
  if (!Number.isFinite(sx)) sx = Number.isFinite(sy) ? sy : 1
  if (!Number.isFinite(sy)) sy = sx
  // Two neighbours do not need to stand a whole card apart.
  const most = 220 / (median(nearestNeighbours(nodes, 1)) || 1)
  sx = Math.min(sx, sy * MAX_STRETCH, most)
  sy = Math.min(sy, sx * MAX_STRETCH, most)
  const offX = (width - spanX * sx) / 2
  const offY = (height - spanY * sy) / 2
  for (const n of nodes)
    at.set(n.id, { id: n.id, x: offX + (n.x - minX) * sx, y: offY + (n.y - minY) * sy })

  const spots = [...at.values()]
  const size = clamp(median(nearestNeighbours(spots, 200)) * 0.55, 7, 34)

  const taken: (Rect & { id?: string })[] = spots.map((p) => ({
    id: p.id,
    x0: p.x - size / 2,
    y0: p.y - size / 2,
    x1: p.x + size / 2,
    y1: p.y + size / 2,
  }))
  const labels: PlanLabel[] = []
  // The best connected devices are the ones a person looks for, so they pick their spot first.
  for (const n of [...nodes].sort((a, b) => b.weight - a.weight)) {
    const p = at.get(n.id) as Spot
    const text = shortName(n.name)
    const w = text.length * CHAR
    const gap = size / 2 + 5
    const options: PlanLabel[] = [
      { id: n.id, text, x: p.x, y: p.y + gap + PLAN_FONT * 0.8, anchor: 'middle' },
      { id: n.id, text, x: p.x, y: p.y - gap - 1, anchor: 'middle' },
      { id: n.id, text, x: p.x + gap, y: p.y + PLAN_FONT * 0.35, anchor: 'start' },
      { id: n.id, text, x: p.x - gap, y: p.y + PLAN_FONT * 0.35, anchor: 'end' },
    ]
    for (const o of options) {
      const r = labelRect(o, w)
      if (r.x0 < 4 || r.x1 > width - 4 || r.y0 < 4 || r.y1 > height - 4) continue
      if (taken.some((t) => t.id !== n.id && overlaps(r, t))) continue
      taken.push(r)
      labels.push(o)
      break
    }
  }
  return { at, size, labels }
}

/** The box a name takes up, with a little air around it. */
export function labelRect(l: PlanLabel, w = l.text.length * CHAR): Rect {
  const x0 = l.anchor === 'middle' ? l.x - w / 2 : l.anchor === 'start' ? l.x : l.x - w
  return { x0: x0 - 3, x1: x0 + w + 3, y0: l.y - PLAN_FONT, y1: l.y + 4 }
}
