// Which DHCP servers a host can reach. Kept apart from the page so it can be tested with plain topologies.

// All node ids reachable from `start` across the (undirected) edges
export function reachableFrom(
  start: string,
  edges: { source: string; target: string }[],
): Set<string> {
  const adj = new Map<string, string[]>()
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, [])
    if (!adj.has(e.target)) adj.set(e.target, [])
    adj.get(e.source)!.push(e.target)
    adj.get(e.target)!.push(e.source)
  }
  const seen = new Set([start])
  const q = [start]
  while (q.length) {
    const c = q.shift()!
    for (const nb of adj.get(c) ?? [])
      if (!seen.has(nb)) {
        seen.add(nb)
        q.push(nb)
      }
  }
  return seen
}

// Devices that end a broadcast domain: a frame sent to ff:ff:ff:ff:ff:ff is never routed across them.
const L3_TYPES = new Set(['router', 'l3switch', 'firewall'])

/**
 * The DHCP servers a host's Discover can actually reach. A DHCP Discover is a broadcast, so it stays inside the host's
 * Layer-2 segment: it crosses switches and access points but stops at the first router, L3 switch or firewall. The
 * one way out is a relay (ip helper-address) on such a device in the segment, which turns it into a unicast to the
 * server and from there it is ordinary routed traffic.
 */
export function dhcpServersReachable(
  hostId: string,
  nodes: { id: string; type: string; relay: boolean; isServer: boolean }[],
  edges: { source: string; target: string }[],
): { servers: string[]; viaRelay: boolean; gateways: string[] } {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const adj = new Map<string, string[]>()
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, [])
    if (!adj.has(e.target)) adj.set(e.target, [])
    adj.get(e.source)!.push(e.target)
    adj.get(e.target)!.push(e.source)
  }
  const segment = new Set([hostId])
  const queue = [hostId]
  const relays: string[] = []
  const gateways: string[] = []
  while (queue.length) {
    const cur = queue.shift()!
    const here = byId.get(cur)
    // A router, L3 switch or firewall is part of the segment (it has an interface in it) but the broadcast ends there.
    if (here && cur !== hostId && L3_TYPES.has(here.type)) {
      gateways.push(cur)
      if (here.relay) relays.push(cur)
      continue
    }
    for (const nb of adj.get(cur) ?? [])
      if (!segment.has(nb)) {
        segment.add(nb)
        queue.push(nb)
      }
  }
  const local = [...segment].filter((id) => byId.get(id)?.isServer)
  const beyond = new Set<string>()
  for (const relay of relays) for (const id of reachableFrom(relay, edges)) beyond.add(id)
  const remote = [...beyond].filter((id) => !segment.has(id) && byId.get(id)?.isServer)
  return {
    servers: [...local, ...remote],
    viaRelay: local.length === 0 && remote.length > 0,
    gateways,
  }
}
