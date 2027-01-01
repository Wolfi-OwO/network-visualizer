/**
 * Where the 3D camera stands so the whole network fills the card on the home page. Plain arithmetic without three.js, so
 * it can be tested without a browser.
 */
import { clamp, nearestNeighbours } from './plan-layout.ts'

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
