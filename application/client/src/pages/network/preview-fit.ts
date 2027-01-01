/**
 * Framing for the network card on the home page: where the flat plan puts its markers and names, and where the 3D
 * camera stands so the whole network fills the card. Plain arithmetic without three.js, because the plan is part of the
 * first paint and must not pull the 3D code in with it.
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

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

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

/** Something the camera has to keep in view: a column at (x, z) that is `h` high and `r` wide to each side. */
export interface Solid {
  x: number
  z: number
  h: number
  r: number
}

/** Share of the view, from each edge, that has to stay free (buttons, breathing room). */
export interface Inset {
  left: number
  right: number
  top: number
  bottom: number
}

export interface CameraFit {
  tx: number
  tz: number
  dist: number
  yaw: number
  pitch: number
}

/** Height of the point the orbit camera looks at. */
export const LOOK_Y = 0.3

interface Basis {
  right: [number, number, number]
  up: [number, number, number]
  /** From the target towards the camera. */
  back: [number, number, number]
}
function basis(yaw: number, pitch: number): Basis {
  const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)]
  return { right: [cy, 0, -sy], up: [-sy * sp, cp, -cy * sp], back: [sy * cp, sp, cy * cp] }
}
const dot = (a: [number, number, number], x: number, y: number, z: number) =>
  a[0] * x + a[1] * y + a[2] * z

/** Where the corners of the solids land on screen, in -1..1, for a given camera. */
export function project(
  solids: Solid[],
  fit: CameraFit,
  aspect: number,
  fov: number,
): { x: number; y: number }[] {
  const b = basis(fit.yaw, fit.pitch)
  const ty = Math.tan((fov * Math.PI) / 360)
  const out: { x: number; y: number }[] = []
  for (const s of solids)
    for (const y of [0, s.h])
      for (const [dx, dy] of [
        [-s.r, -s.r * Math.sin(fit.pitch)],
        [s.r, s.r * Math.sin(fit.pitch)],
      ] as const) {
        const [x, h, z] = [s.x - fit.tx, y - LOOK_Y, s.z - fit.tz]
        const depth = fit.dist - dot(b.back, x, h, z)
        out.push({
          x: (dot(b.right, x, h, z) + dx) / (depth * ty * aspect),
          y: (dot(b.up, x, h, z) + dy) / (depth * ty),
        })
      }
  return out
}

// The flat plan shows first and the 3D view fades in over it, so turning far away from "up is north" costs a view points.
const YAWS = [0, 0.2, -0.2, 0.4, -0.4, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2, 1.5, -1.5]
const PITCHES = [0.62, 0.74, 0.86, 0.98]

/** The camera that shows every solid as large as the free part of the view allows. */
export function fitCamera(solids: Solid[], aspect: number, fov: number, inset: Inset): CameraFit {
  const ty = Math.tan((fov * Math.PI) / 360)
  const tx = ty * aspect
  const L = -1 + inset.left * 2
  const R = 1 - inset.right * 2
  const B = -1 + inset.bottom * 2
  const T = 1 - inset.top * 2
  const cx = solids.reduce((s, p) => s + p.x, 0) / Math.max(1, solids.length)
  const cz = solids.reduce((s, p) => s + p.z, 0) / Math.max(1, solids.length)
  const reach = solids.reduce((m, p) => Math.max(m, Math.hypot(p.x - cx, p.z - cz) + p.r + p.h), 1)

  let best: CameraFit = { tx: cx, tz: cz, dist: 12, yaw: 0.6, pitch: 0.62 }
  let bestScore = -Infinity
  for (const pitch of PITCHES)
    for (const yaw of YAWS) {
      const b = basis(yaw, pitch)
      const pts: { u: number; v: number; d: number }[] = []
      for (const s of solids)
        for (const y of [0, s.h]) {
          const [x, h, z] = [s.x - cx, y - LOOK_Y, s.z - cz]
          const [u, v, d] = [dot(b.right, x, h, z), dot(b.up, x, h, z), dot(b.back, x, h, z)]
          const rv = s.r * Math.sin(pitch)
          pts.push({ u: u - s.r, v: v - rv, d }, { u: u + s.r, v: v + rv, d })
        }
      // For one distance each point allows a range of sideways and upward camera shifts; it fits if the ranges meet.
      const shifts = (dist: number) => {
        let [u0, u1, v0, v1] = [-Infinity, Infinity, -Infinity, Infinity]
        for (const p of pts) {
          const depth = dist - p.d
          if (depth <= 0.5) return null
          u0 = Math.max(u0, p.u - R * tx * depth)
          u1 = Math.min(u1, p.u - L * tx * depth)
          v0 = Math.max(v0, p.v - T * ty * depth)
          v1 = Math.min(v1, p.v - B * ty * depth)
        }
        return u0 <= u1 && v0 <= v1 ? { u: (u0 + u1) / 2, v: (v0 + v1) / 2 } : null
      }
      let lo = 0
      let hi = reach * 2
      while (!shifts(hi) && hi < 1e6) hi *= 2
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2
        if (shifts(mid)) hi = mid
        else lo = mid
      }
      const s = shifts(hi)
      if (!s) continue
      // Slide the look-at point along the line of sight to the height the orbit camera turns around.
      const k = (b.up[1] * s.v) / b.back[1]
      const fit: CameraFit = {
        tx: cx + b.right[0] * s.u + b.up[0] * s.v - b.back[0] * k,
        tz: cz + b.right[2] * s.u + b.up[2] * s.v - b.back[2] * k,
        dist: hi + k,
        yaw,
        pitch,
      }
      const seen = project(solids, fit, aspect, fov)
      const w = Math.max(...seen.map((p) => p.x)) - Math.min(...seen.map((p) => p.x))
      const h = Math.max(...seen.map((p) => p.y)) - Math.min(...seen.map((p) => p.y))
      const score = w * h * (1 - 0.3 * (Math.abs(yaw) / 1.5))
      if (score > bestScore) {
        bestScore = score
        best = fit
      }
    }
  // One or two devices alone would fill the card edge to edge; give them some floor to stand on.
  return { ...best, dist: Math.max(best.dist, 11) }
}

/** Per-device enlargement: a device must stay visible from far away without running into its neighbour. */
export function modelScales(points: { x: number; y: number }[]): number[] {
  if (points.length === 0) return []
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const span = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  const wanted = clamp(span / 38, 1, 8)
  return nearestNeighbours(points, 100).map((d) => clamp(d * 0.48, 0.8, wanted))
}
