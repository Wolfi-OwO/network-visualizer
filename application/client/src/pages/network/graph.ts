// Plain graph searches over the topology links. Links are undirected, so both searches share one adjacency list.

type Link = { id?: string; source: string; target: string }

function adjacency(edges: Link[]): Map<string, { node: string; edge?: string }[]> {
  const adj = new Map<string, { node: string; edge?: string }[]>()
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, [])
    if (!adj.has(e.target)) adj.set(e.target, [])
    adj.get(e.source)!.push({ node: e.target, edge: e.id })
    adj.get(e.target)!.push({ node: e.source, edge: e.id })
  }
  return adj
}

// All node ids reachable from `start` across the links
export function reachableFrom(start: string, edges: Link[]): Set<string> {
  const adj = adjacency(edges)
  const seen = new Set([start])
  const q = [start]
  while (q.length) {
    const c = q.shift()!
    for (const nb of adj.get(c) ?? [])
      if (!seen.has(nb.node)) {
        seen.add(nb.node)
        q.push(nb.node)
      }
  }
  return seen
}

// Shortest path (node ids + edge ids) between two nodes over the links
export function findPath(
  src: string,
  dst: string,
  edges: { id: string; source: string; target: string }[],
): { path: string[]; edgePath: string[] } | null {
  if (src === dst) return { path: [src], edgePath: [] }
  const adj = adjacency(edges)
  const prev = new Map<string, { node: string; edge: string }>()
  const seen = new Set([src])
  const q = [src]
  while (q.length) {
    const cur = q.shift()!
    if (cur === dst) break
    for (const nb of adj.get(cur) ?? []) {
      if (!seen.has(nb.node)) {
        seen.add(nb.node)
        prev.set(nb.node, { node: cur, edge: nb.edge! })
        q.push(nb.node)
      }
    }
  }
  if (!seen.has(dst)) return null
  const path: string[] = [dst]
  const edgePath: string[] = []
  let cur = dst
  while (cur !== src) {
    const p = prev.get(cur)!
    path.unshift(p.node)
    edgePath.unshift(p.edge)
    cur = p.node
  }
  return { path, edgePath }
}
