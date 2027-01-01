// The home network as a tree: what the scanner (public/netviz-scan.py) or the old pasted commands found, plus
// whatever the user corrected. Everything from outside is checked here, because a link can carry any data.
import type { NetworkEdge, NetworkNode } from '../../../src/types/network.ts'
import type { Drawing } from './my-network.ts'

export const KIND_NAMES = {
  router: 'Router',
  mesh_router: 'Mesh router',
  mesh_satellite: 'Mesh satellite',
  switch: 'Switch',
  l3switch: 'Layer 3 switch',
  ap: 'Access point',
  repeater: 'Repeater',
  powerline: 'Powerline adapter',
  pc: 'Computer',
  laptop: 'Laptop',
  phone: 'Phone or tablet',
  tv: 'TV or streaming box',
  speaker: 'Speaker',
  console: 'Game console',
  printer: 'Printer',
  camera: 'Camera',
  nas: 'Storage (NAS)',
  server: 'Server',
  vm: 'Virtual machine',
  hub: 'Smart home hub',
  iot: 'Smart device',
  unknown: 'Unknown device',
} as const

export type Kind = keyof typeof KIND_NAMES
export type Link = 'wired' | 'wifi' | 'powerline' | 'unknown'
export type Backhaul = 'dedicated' | 'shared' | undefined

export type Field = 'name' | 'kind' | 'link' | 'backhaul' | 'parent'

export interface Device {
  id: string
  name: string
  kind: Kind
  parent: string | null
  link: Link
  ip?: string
  mac?: string
  model?: string
  band?: string
  /** The socket it is plugged into, as the switch or router names it. */
  port?: string
  /** Gets its power over the network cable. */
  poe?: boolean
  /** Mesh backhaul type for satellites/repeaters. */
  backhaul?: Backhaul
  /** Where it hangs is assumed, not seen. */
  guess?: boolean
  /** Changed by hand. `fixed` says what, and a newer scan keeps exactly that: a new name must not pin an old place. */
  edited?: boolean
  fixed?: Field[]
  position?: { x: number; y: number }
}

export interface HomeNet {
  devices: Device[]
  notes: string[]
  self?: string
}

const KEY = 'netviz.mynetwork'
const MAX = 500
const INFRA: Kind[] = ['router', 'mesh_router', 'mesh_satellite', 'switch', 'l3switch', 'ap', 'repeater', 'powerline']

const text = (value: unknown, length = 60) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, length) : undefined)

/** Every device ends up below exactly one root: missing parents and loops are cut.
 *  A device whose access point is unknown stays at the router, marked as a guess: only the router knows it,
 *  and spreading such devices over the satellites showed placements nobody had measured. */
function tree(devices: Device[]): Device[] {
  const byId = new Map(devices.map((d) => [d.id, d]))
  for (const d of devices) if (d.parent && (!byId.has(d.parent) || d.parent === d.id)) d.parent = null
  const root = devices.find((d) => !d.parent && d.kind === 'router') ?? devices.find((d) => !d.parent) ?? devices[0]
  if (!root) return devices
  root.parent = null
  for (const d of devices) {
    const seen = new Set([d.id])
    let at = d
    while (at.parent) {
      if (seen.has(at.parent)) {
        at.parent = at === root ? null : root.id
        at.guess = true
        break
      }
      seen.add(at.parent)
      at = byId.get(at.parent)!
    }
    if (d !== root && !d.parent) Object.assign(d, { parent: root.id, guess: true })
  }
  return devices
}

export function parseScan(raw: unknown): HomeNet | null {
  const data = raw as { netvizScan?: number; devices?: unknown[]; notes?: unknown[]; self?: unknown }
  if (data?.netvizScan !== 1 || !Array.isArray(data.devices)) return null
  const seen = new Set<string>()
  const devices: Device[] = []
  for (const item of data.devices.slice(0, MAX)) {
    const d = item as Record<string, unknown>
    const id = text(d?.id)
    if (!id || seen.has(id)) continue
    seen.add(id)
    const ip = text(d.ip, 15)
    const link = d.link === 'wired' || d.link === 'wifi' || d.link === 'powerline' ? d.link : 'unknown'
    const backhaul = d.backhaul === 'dedicated' || d.backhaul === 'shared' ? d.backhaul : undefined
    devices.push({
      id,
      name: text(d.name, 40) ?? (ip ? `Device ${ip.split('.').slice(2).join('.')}` : 'Device'),
      kind: typeof d.kind === 'string' && d.kind in KIND_NAMES ? (d.kind as Kind) : 'unknown',
      parent: text(d.parent) ?? null,
      link,
      ip,
      mac: text(d.mac, 17),
      model: text(d.model, 40),
      band: text(d.band, 20),
      port: text(d.port, 30),
      poe: d.poe === true,
      backhaul,
      guess: d.guess === true,
    })
  }
  if (!devices.length) return null
  const processed = tree(devices)
  return {
    devices: processed,
    notes: Array.isArray(data.notes) ? data.notes.slice(0, 10).map((n) => text(n, 400) ?? '').filter(Boolean) : [],
    self: text(data.self),
  }
}

/** The `#scan=` part of the address the scanner opens: gzipped JSON in URL-safe base64. */
export async function readScanLink(hash: string): Promise<HomeNet | null> {
  const packed = hash.match(/^#scan=([\w-]+)$/)?.[1]
  if (!packed || packed.length > 200_000) return null
  try {
    const bytes = Uint8Array.from(atob(packed.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
    const json = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    return parseScan(JSON.parse(json))
  } catch {
    return null
  }
}

/** A drawing saved by the first version of this page: addresses only. */
export function fromOld(read: Drawing): HomeNet {
  const router = read.nodes.find((n) => n.type === 'router')
  const devices: Device[] = read.nodes
    .filter((n) => n.type !== 'switch')
    .map((n) => ({
      id: n.id,
      name: n.label,
      kind: n === router ? 'router' : n.id === 'own-self' ? 'pc' : 'unknown',
      parent: n === router ? null : (router?.id ?? null),
      link: 'unknown',
      ip: n.config.interfaces?.[0]?.ipAddress,
      mac: n.config.interfaces?.[0]?.macAddress,
      guess: n !== router,
    }))
  const processed = tree(devices)
  return { devices: processed, notes: ['Scan again to get names, types and how devices are connected.'], self: 'own-self' }
}

/** Keeps what you changed by hand when you scan again. Devices are recognised by hardware address, else by IP. */
export function keepEdits(next: HomeNet, old: HomeNet | null): HomeNet {
  if (!old) return next
  // A box the scan only guessed borrows the hardware address of what sits behind it, so it is nobody's `mac`.
  const key = (d: Device) => (d.id.startsWith('hidden-') ? d.id : (d.mac ?? d.ip ?? d.id))
  // Behind an extender a device shows no address of its own, and one scan may see the extender and the next may not.
  // Then only the IP address says it is still the same device.
  // Several devices can answer with one hardware address (an extender, a soundbar). Only one of them keeps it, and which
  // one can change between scans. A device without an address of its own shows that this one was borrowed.
  const bare = new Set([...next.devices, ...old.devices].filter((d) => d.ip && !d.mac).map((d) => d.ip))
  const borrowed = (a: Device, b: Device) => !!a.ip && !!b.ip && a.ip !== b.ip && (bare.has(a.ip) || bare.has(b.ip))
  const matcher = (devices: Device[]) => {
    const byKey = new Map(devices.map((d) => [key(d), d]))
    const byIp = new Map(devices.filter((d) => d.ip && !d.id.startsWith('hidden-')).map((d) => [d.ip, d]))
    return (d: Device) => {
      const same = byKey.get(key(d))
      if (same && !borrowed(same, d)) return same
      const there = d.ip ? byIp.get(d.ip) : undefined
      return there && (!there.mac || !d.mac) ? there : undefined
    }
  }
  const inNext = matcher(next.devices)
  const oldById = new Map(old.devices.map((d) => [d.id, d]))
  const before = matcher(old.devices.filter((d) => d.edited))
  // Devices you added yourself (a switch no scan can see) come along.
  const added = old.devices.filter((d) => d.id.startsWith('added-'))
  const move = (id: string | null) => {
    const parent = id ? oldById.get(id) : undefined
    return parent ? (inNext(parent)?.id ?? (parent.id.startsWith('added-') ? parent.id : null)) : null
  }
  const devices = [...next.devices, ...added.filter((a) => !next.devices.some((d) => d.id === a.id))].map((d): Device => {
    const mine = before(d)
    if (!mine) return { ...d }
    const place = move(mine.parent)
    // Saved before `fixed` existed: nobody knows what was changed. What the new scan measured wins then, except below
    // a switch you added, which no scan can see.
    const fixed: Field[] = d.id.startsWith('added-') ? ['name', 'kind', 'link', 'backhaul', 'parent'] : mine.fixed ?? [
      'name',
      'kind',
      ...(d.link === 'unknown' ? (['link'] as const) : []),
      ...(d.backhaul ? [] : (['backhaul'] as const)),
      ...(d.guess || place?.startsWith('added-') ? (['parent'] as const) : []),
    ]
    const kept = { ...d, edited: true, position: mine.position, fixed: fixed.filter((field) => field !== 'parent' || place) }
    for (const field of kept.fixed) if (field !== 'parent') Object.assign(kept, { [field]: mine[field] })
    return kept.fixed.includes('parent') ? { ...kept, parent: place, guess: false } : kept
  })
  const processed = tree(withoutTwins(devices, next))
  return { ...next, devices: processed }
}

/** The scan draws a box it cannot see (`hidden-…`) when several devices share a socket. If you already added that box
 *  yourself, yours stays and takes over what else hangs there. One that holds nothing any more goes. */
function withoutTwins(devices: Device[], scanned: HomeNet): Device[] {
  const gone = new Set<string>()
  for (const hidden of devices.filter((d) => d.id.startsWith('hidden-') && !d.edited)) {
    const onSocket = new Set(scanned.devices.filter((d) => d.parent === hidden.id).map((d) => d.id))
    const owners = new Set(devices.filter((d) => onSocket.has(d.id) && d.parent?.startsWith('added-')).map((d) => d.parent))
    const owner = devices.find((d) => owners.has(d.id) && d.parent === hidden.parent)
    if (owner && owners.size === 1) for (const d of devices) if (d.parent === hidden.id) d.parent = owner.id
    if (!devices.some((d) => d.parent === hidden.id)) gone.add(hidden.id)
  }
  return devices.filter((d) => !gone.has(d.id))
}

/** A change made by hand, remembered field by field. */
export function change(device: Device, by: Partial<Pick<Device, Field>>): Device {
  const fixed = [...new Set([...(device.fixed ?? []), ...(Object.keys(by) as Field[])])]
  return { ...device, ...by, edited: true, fixed, guess: 'parent' in by ? false : device.guess }
}

export function below(devices: Device[], id: string): Set<string> {
  const found = new Set([id])
  for (let grew = true; grew; ) {
    grew = false
    for (const d of devices) {
      if (d.parent && found.has(d.parent) && !found.has(d.id)) {
        found.add(d.id)
        grew = true
      }
    }
  }
  return found
}

export const WIDTH = 208
// Devices stand 36 in from their column, and the next column's line needs room beside them.
const COLUMN = 288
const ROW = 84

/**
 * Network devices get a column each, one step lower than what they hang on; their own devices are stacked
 * underneath. Lines only ever run down a column or along the gap above it, so none of them cross.
 */
export function layout(devices: Device[]): Map<string, { x: number; y: number }> {
  const children = new Map<string | null, Device[]>()
  for (const d of devices) children.set(d.parent, [...(children.get(d.parent) ?? []), d])
  const isBranch = (d: Device) => INFRA.includes(d.kind) || children.has(d.id)
  const order = (a: Device, b: Device) => (a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))
  const places = new Map<string, { x: number; y: number }>()
  let column = 0
  const place = (device: Device, y: number) => {
    const x = column * COLUMN
    places.set(device.id, { x, y })
    const own = children.get(device.id) ?? []
    const leaves = own.filter((d) => !isBranch(d)).sort(order)
    const perColumn = 10
    leaves.forEach((leaf, i) => places.set(leaf.id, { x: x + 36 + Math.floor(i / perColumn) * COLUMN, y: y + 110 + (i % perColumn) * ROW }))
    column += Math.max(1, Math.ceil(leaves.length / perColumn))
    for (const branch of own.filter(isBranch).sort(order)) place(branch, y + 124)
  }
  for (const root of children.get(null) ?? []) place(root, 0)
  return places
}

/** For the builder, which needs a switch wherever more than one device shares a router port. */
export function toBuilder({ devices }: HomeNet): Drawing {
  const root = devices.find((d) => !d.parent)
  const places = layout(devices)
  const nodes: NetworkNode[] = []
  const edges: NetworkEdge[] = []
  const link = (source: string, target: string) =>
    edges.push({ id: `e-${source}-${target}`, source, target, config: { bandwidth: '1 Gbps', latency: '0.2ms', duplex: 'full', status: 'up' } })
  const children = (id: string) => devices.filter((d) => d.parent === id)

  for (const d of devices) {
    const type: NetworkNode['type'] = d === root ? 'router' : children(d.id).length || INFRA.includes(d.kind) ? 'switch' : d.kind === 'server' || d.kind === 'nas' ? 'server' : 'pc'
    const port = type === 'pc' ? 'Ethernet' : 'eth0'
    nodes.push({
      id: d.id,
      type,
      label: d.name,
      // Builder devices are taller than the ones on the home page.
      position: { x: places.get(d.id)!.x, y: places.get(d.id)!.y * 1.5 },
      config: {
        hostname: d.name,
        ...(d.ip ? { interfaces: [{ name: port, ipAddress: d.ip, subnetMask: '255.255.255.0', cidr: '/24', macAddress: d.mac, status: 'up' as const }] } : {}),
        ...(d.ip && root?.ip && d !== root && type !== 'switch'
          ? { routingTable: [{ id: `${d.id}-default`, destination: '0.0.0.0', mask: '0.0.0.0', gateway: root.ip, interface: port, metric: 1, type: 'default' as const }] }
          : {}),
      },
    })
  }
  const hub = root && children(root.id).length > 1 ? `${root.id}-switch` : null
  if (hub && root) {
    nodes.push({ id: hub, type: 'switch', label: 'Switch in the router', position: { x: places.get(root.id)!.x + 20, y: 72 }, config: { hostname: 'Switch' } })
    link(root.id, hub)
  }
  for (const d of devices) if (d.parent) link(d.parent === root?.id && hub ? hub : d.parent, d.id)
  return { nodes, edges }
}

export function loadMyNetwork(): HomeNet | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as (HomeNet & Partial<Drawing>) | null
    if (saved?.devices?.length) return { ...saved, devices: tree(saved.devices), notes: saved.notes ?? [] }
    // A drawing from before this version.
    return saved?.nodes?.length ? fromOld(saved as unknown as Drawing) : null
  } catch {
    return null
  }
}

export function saveMyNetwork(network: HomeNet | null): void {
  try {
    if (network) localStorage.setItem(KEY, JSON.stringify(network))
    else localStorage.removeItem(KEY)
  } catch {
    /* storage blocked: the drawing lasts until the page is closed */
  }
}
