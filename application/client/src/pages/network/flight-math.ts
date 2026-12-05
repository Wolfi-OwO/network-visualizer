/** Point (in flow coordinates) a fraction `t` along an edge's hidden motion path. */
export function samplePoint(
  edgeId: string,
  reversed: boolean,
  t: number,
): { x: number; y: number } | null {
  const el = document.getElementById(`${edgeId}-${reversed ? 'mr' : 'mf'}`) as SVGPathElement | null
  if (!el || typeof el.getTotalLength !== 'function') return null
  const len = el.getTotalLength()
  if (!len) return null
  const pt = el.getPointAtLength(Math.min(1, Math.max(0, t)) * len)
  return { x: pt.x, y: pt.y }
}
