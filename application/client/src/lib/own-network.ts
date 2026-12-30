// Draws a network from what the user's own computer already knows about it. A web page may not scan the local
// network, so the user runs the system's own commands and pastes the output; it is read here, in the browser.
import type { NetworkEdge, NetworkNode } from '../../../src/types/network.ts'

export const MAX_NEIGHBORS = 100

export interface OwnNetwork {
  nodes: NetworkNode[]
  edges: NetworkEdge[]
  /** Devices read from the output, without this computer and the router. */
  neighbors: number
  /** Addresses left out because they belong to another subnet (a second adapter, a container bridge). */
  otherSubnets: number
}

const IPV4 = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/
const MAC = /(?<![0-9a-f:-])(?:[0-9a-f]{1,2}[:-]){5}[0-9a-f]{1,2}(?![0-9a-f:-])/i

const toNumber = (ip: string) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0)
const valid = (ip: string) => ip.split('.').every((part) => Number(part) <= 255)
const maskOf = (prefix: number) =>
  [0, 1, 2, 3].map((i) => 256 - 2 ** (8 - Math.min(8, Math.max(0, prefix - i * 8)))).join('.')
const prefixOf = (mask: string) => toNumber(mask).toString(2).replace(/0+$/, '').length
const sameSubnet = (a: string, b: string, prefix: number) =>
  Math.floor(toNumber(a) / 2 ** (32 - prefix)) === Math.floor(toNumber(b) / 2 ** (32 - prefix))

interface Read {
  self?: { ip: string; prefix: number; mac?: string }
  gateway?: string
  neighbors: Map<string, { mac: string; name?: string }>
}

function read(text: string): Read {
  const out: Read = { neighbors: new Map() }
  const own: { ip: string; prefix: number }[] = []
  let gatewayLine = false
  for (const line of text.split(/\r?\n/)) {
    const ip = line.match(IPV4)?.[0]
    // ipconfig (English or German) puts the gateway after its label, sometimes on the line below an IPv6 one.
    if (/default gateway|standardgateway/i.test(line)) gatewayLine = true
    else if (/[a-z]\s*\.[ .]*:/i.test(line)) gatewayLine = false
    if (!ip || !valid(ip)) continue
    const route = line.match(/^\s*default\s+(?:via\s+)?([\d.]+)/i)?.[1]
    if (route) out.gateway ??= route
    else if (gatewayLine) out.gateway ??= ip
    const inet = line.match(
      /\binet\s+([\d.]+)(?:\/(\d+))?(?:\s+netmask\s+(0x[0-9a-f]{8}|[\d.]+))?/i,
    )
    const windows = line.match(/IPv4[^:]*:\s*([\d.]+)/i)?.[1]
    if (inet && !inet[1].startsWith('127.')) {
      const mask = inet[3]?.startsWith('0x')
        ? Number(inet[3]).toString(2).replace(/0+$/, '').length
        : inet[3]
          ? prefixOf(inet[3])
          : 24
      own.push({ ip: inet[1], prefix: inet[2] ? Number(inet[2]) : mask })
    } else if (windows) own.push({ ip: windows, prefix: 24 })
    const mask = line.match(/(?:subnet mask|subnetzmaske)[ .]*:\s*([\d.]+)/i)?.[1]
    if (mask && own.length) own[own.length - 1].prefix = prefixOf(mask)

    const raw = line.match(MAC)?.[0]
    if (!raw) continue
    // macOS drops leading zeros (a:b:c:…), Windows writes dashes.
    const mac = raw
      .split(/[:-]/)
      .map((b) => b.padStart(2, '0'))
      .join(':')
      .toLowerCase()
    const first = Number(ip.split('.')[0])
    if (
      mac === 'ff:ff:ff:ff:ff:ff' ||
      mac.startsWith('01:00:5e') ||
      mac === '00:00:00:00:00:00' ||
      first >= 224
    )
      continue
    const name = line.match(/^\s*([^\s?(]+)\s+\(/)?.[1]
    out.neighbors.set(ip, { mac, name })
  }
  // With several adapters, the one that reaches the router is the network meant.
  const self = own.find((a) => out.gateway && sameSubnet(a.ip, out.gateway, a.prefix)) ?? own[0]
  out.self = self
  return out
}

/** Null when the text holds no neighbour at all. */
export function readOwnNetwork(text: string): OwnNetwork | null {
  const { self, gateway: routed, neighbors } = read(text)
  const anchor = self?.ip ?? routed ?? neighbors.keys().next().value
  if (!anchor || (!neighbors.size && !self)) return null
  const prefix = self?.prefix ?? 24
  // Routers are almost always the first address; only a guess when the output does not name one.
  const gateway =
    routed ??
    [...neighbors.keys()].find((ip) => ip.endsWith('.1') && sameSubnet(ip, anchor, prefix))
  const inside = [...neighbors].filter(([ip]) => sameSubnet(ip, anchor, prefix))
  const hosts = inside
    .filter(([ip]) => ip !== gateway && ip !== self?.ip)
    .sort(([a], [b]) => toNumber(a) - toNumber(b))
    .slice(0, MAX_NEIGHBORS)

  const nodes: NetworkNode[] = []
  const edges: NetworkEdge[] = []
  const add = (
    id: string,
    type: NetworkNode['type'],
    label: string,
    x: number,
    y: number,
    ip?: string,
    mac?: string,
  ) => {
    const port = type === 'pc' ? 'Ethernet' : 'eth0'
    nodes.push({
      id,
      type,
      label,
      position: { x, y },
      config: {
        hostname: label,
        ...(ip
          ? {
              interfaces: [
                {
                  name: port,
                  ipAddress: ip,
                  subnetMask: maskOf(prefix),
                  cidr: `/${prefix}`,
                  macAddress: mac,
                  status: 'up' as const,
                },
              ],
            }
          : {}),
        ...(ip && gateway && type !== 'router'
          ? {
              routingTable: [
                {
                  id: `${id}-default`,
                  destination: '0.0.0.0',
                  mask: '0.0.0.0',
                  gateway,
                  interface: port,
                  metric: 1,
                  type: 'default' as const,
                },
              ],
            }
          : {}),
      },
    })
  }
  const link = (a: string, b: string) =>
    edges.push({
      id: `e-${a}-${b}`,
      source: a,
      target: b,
      config: { bandwidth: '1 Gbps', latency: '0.2ms', duplex: 'full', status: 'up' },
    })

  const columns = Math.max(4, Math.min(8, Math.ceil(Math.sqrt(hosts.length + 1) * 1.4)))
  const middle = ((columns - 1) * 230) / 2
  add('own-switch', 'switch', 'Switch', middle, 170)
  if (gateway) {
    add('own-router', 'router', 'Router', middle, 0, gateway, neighbors.get(gateway)?.mac)
    link('own-router', 'own-switch')
  }
  const devices = [
    ...(self
      ? [{ id: 'own-self', label: 'This computer', ip: self.ip, mac: neighbors.get(self.ip)?.mac }]
      : []),
    ...hosts.map(([ip, n], i) => ({
      id: `own-${i + 1}`,
      label: n.name ?? `Device ${ip.split('.').slice(2).join('.')}`,
      ip,
      mac: n.mac,
    })),
  ]
  devices.forEach((d, i) => {
    add(d.id, 'pc', d.label, (i % columns) * 230, 340 + Math.floor(i / columns) * 130, d.ip, d.mac)
    link('own-switch', d.id)
  })
  return { nodes, edges, neighbors: hosts.length, otherSubnets: neighbors.size - inside.length }
}
