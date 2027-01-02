// Wireless coverage. An access point reaches every wireless device inside its radius, so those devices need
// no cable. The links are derived from positions on every change instead of being drawn by hand, which is
// also why moving a laptop out of range drops it from the network.
//
// What is modelled: Wi-Fi generation (speed and backwards compatibility), signal strength falling with
// distance, and repeaters that take over a cell's signal and hand it on at half the speed, because a repeater
// has one radio for both directions. Mesh systems (a router plus up to four satellites, like Orbi or Deco) keep
// a separate backhaul radio, so a satellite passes on almost its full speed; one that has a cable runs at the
// full speed of its generation. Channels, interference, band steering and roaming are left out.

export type WifiStandard = 'wifi4' | 'wifi5' | 'wifi6' | 'wifi6e' | 'wifi7'

interface StandardInfo {
  label: string
  /** Realistic best-case throughput of a typical two-stream device, not the marketing PHY rate. */
  mbps: number
  /** Default radius in canvas pixels. Wi-Fi 5 and newer share one reach, so a newer standard never covers less than an older one; only Wi-Fi 4 (2.4 GHz) reaches further. */
  radius: number
  band: string
}

export const WIFI_STANDARDS: Record<WifiStandard, StandardInfo> = {
  wifi4: { label: 'Wi-Fi 4 (802.11n)', mbps: 300, radius: 300, band: '2.4 / 5 GHz' },
  wifi5: { label: 'Wi-Fi 5 (802.11ac)', mbps: 867, radius: 260, band: '5 GHz' },
  wifi6: { label: 'Wi-Fi 6 (802.11ax)', mbps: 1200, radius: 260, band: '2.4 / 5 GHz' },
  wifi6e: { label: 'Wi-Fi 6E', mbps: 1800, radius: 260, band: '6 GHz' },
  wifi7: { label: 'Wi-Fi 7 (802.11be)', mbps: 2880, radius: 260, band: '2.4 / 5 / 6 GHz' },
}
const ORDER: WifiStandard[] = ['wifi4', 'wifi5', 'wifi6', 'wifi6e', 'wifi7']

export const WIFI_DEFAULT_RADIUS = WIFI_STANDARDS.wifi6.radius
const REPEATER_RADIUS_FACTOR = 0.7
const MESH_ROUTER_RADIUS_FACTOR = 1.15
const MESH_SATELLITE_RADIUS_FACTOR = 0.95
/** The backhaul band is dedicated and uses the better antennas, so it reaches further than the client cell. */
const BACKHAUL_RANGE_FACTOR = 1.25
/** What a dedicated backhaul radio loses to protocol overhead; a shared repeater radio loses half. */
const BACKHAUL_EFFICIENCY = 0.9
export const MESH_MAX_SATELLITES = 4

export type WifiBands = 1 | 2 | 3 | 4
export const WIFI_BAND_LABELS: Record<WifiBands, string> = {
  1: 'Solo band',
  2: 'Dual band',
  3: 'Tri band (dedicated backhaul)',
  4: 'Quad band (dedicated backhaul)',
}
/** More radios share the clients between more channels, so a cell keeps more of its speed under load. */
const BANDS_CAPACITY: Record<WifiBands, number> = { 1: 0.55, 2: 1, 3: 1.25, 4: 1.5 }
/** One and two radios must carry the mesh traffic on a client band, which costs half the speed. */
const SHARED_BACKHAUL_EFFICIENCY = 0.5

// Mesh kits ship tri-band with one radio reserved for the backhaul; everything else defaults to dual band.
export const bandsOf = (n: { type?: string; config: { wifiBands?: WifiBands } }): WifiBands =>
  n.config.wifiBands ?? (n.type === 'mesh_router' || n.type === 'mesh_satellite' ? 3 : 2)
/** From the third radio on, one band is reserved for the mesh and clients never compete with it. */
const hasDedicatedBackhaul = (n: { type?: string; config: { wifiBands?: WifiBands } }): boolean => bandsOf(n) >= 3
const cellCapacity = (n: WifiNode): number =>
  Math.round(WIFI_STANDARDS[standardOf(n)].mbps * BANDS_CAPACITY[bandsOf(n)])

/** Devices that can join a Wi-Fi network (an access point never does; a repeater joins as well as serves). */
const WIFI_CLIENTS = new Set(['laptop', 'phone', 'printer', 'iot'])
const DEFAULT_CLIENT_STANDARD: Record<string, WifiStandard> = {
  laptop: 'wifi6',
  phone: 'wifi6',
  printer: 'wifi4',
  iot: 'wifi4',
}

export interface WifiNode {
  id: string
  type: string
  position: { x: number; y: number }
  /** An access point's name is the name of its Wi-Fi network. */
  name?: string
  config: {
    powered?: boolean
    gridOff?: boolean
    wifiRadius?: number
    wifiStandard?: WifiStandard
    wifiBands?: 1 | 2 | 3 | 4
    /** Client: the network it is set to join; without one it takes the strongest signal. */
    wifiNetwork?: string
  }
}

export interface WifiLink {
  /** Stable id so React Flow keeps the same edge while the device moves inside the cell. */
  id: string
  /** The cell it joined: an access point or a repeater. */
  apId: string
  clientId: string
  standard: WifiStandard
  rssi: number
  mbps: number
  /** 1 for a device on an access point, 2 behind one repeater, and so on. */
  hops: number
  /** True for a satellite's link to its mesh, as opposed to a client's link. */
  backhaul?: boolean
}

export const wifiLinkId = (clientId: string): string => `wifi-${clientId}`

export const isWifiClient = (type: string): boolean => WIFI_CLIENTS.has(type)
export const isWifiRepeater = (type: string): boolean => type === 'wifi_repeater'
/** Anything that radiates a cell. */
export const isMeshRouter = (type: string): boolean => type === 'mesh_router'
export const isMeshSatellite = (type: string): boolean => type === 'mesh_satellite'
export const isWifiCell = (type: string): boolean =>
  type === 'wifiap' || isWifiRepeater(type) || isMeshRouter(type) || isMeshSatellite(type)

export function standardOf(n: Pick<WifiNode, 'type' | 'config'>): WifiStandard {
  if (n.config.wifiStandard) return n.config.wifiStandard
  return DEFAULT_CLIENT_STANDARD[n.type] ?? 'wifi6'
}

export function radiusOf(n: Pick<WifiNode, 'type' | 'config'>): number {
  if (n.config.wifiRadius) return n.config.wifiRadius
  const base = WIFI_STANDARDS[standardOf(n)].radius
  const factor = isWifiRepeater(n.type)
    ? REPEATER_RADIUS_FACTOR
    : isMeshRouter(n.type)
      ? MESH_ROUTER_RADIUS_FACTOR
      : isMeshSatellite(n.type)
        ? MESH_SATELLITE_RADIUS_FACTOR
        : 1
  return Math.round(base * factor)
}

/** Received signal in dBm: about -35 next to the antenna, -85 at the edge of the cell, falling off faster near the edge. */
export function rssiAt(distance: number, radius: number): number {
  const r = Math.min(1.2, Math.max(0, distance / Math.max(1, radius)))
  return Math.round(-35 - 50 * Math.pow(r, 1.4))
}

/** Share of the best-case speed that survives at this signal level. */
export function signalFactor(rssi: number): number {
  if (rssi >= -55) return 1
  if (rssi >= -65) return 0.7
  if (rssi >= -75) return 0.4
  return 0.12
}

/** 0 to 4 bars. */
export function signalBars(rssi: number): number {
  if (rssi >= -55) return 4
  if (rssi >= -65) return 3
  if (rssi >= -75) return 2
  return 1
}

/** The slower generation sets the speed: every Wi-Fi generation talks to the older ones. */
function slower(a: WifiStandard, b: WifiStandard): WifiStandard {
  return ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b
}

const isOn = (n: WifiNode) => n.config.powered !== false && !n.config.gridOff

/**
 * Which cell each wireless device joins. Repeaters join first (nearest and strongest cell that reaches them),
 * in rounds, so a repeater can hang off another repeater. A client then takes the strongest cell in range.
 * A device that already has a cable (`wired`) stays wired.
 */
export function computeWifiLinks(
  nodes: readonly WifiNode[],
  wired: ReadonlySet<string>,
): WifiLink[] {
  const links: WifiLink[] = []
  // cells[id]: the speed a client behind this cell can expect at best, and how many hops deep it is.
  const cells = new Map<string, { node: WifiNode; cap: number; hops: number; ssid?: string }>()
  for (const ap of nodes.filter((n) => (n.type === 'wifiap' || isMeshRouter(n.type)) && isOn(n))) {
    cells.set(ap.id, { node: ap, cap: cellCapacity(ap), hops: 0, ssid: ap.name })
  }

  const best = (c: WifiNode, meshOnly = false, ssid?: string) => {
    let pick: { cell: { node: WifiNode; cap: number; hops: number; ssid?: string }; rssi: number } | null = null
    for (const cell of cells.values()) {
      if (cell.node.id === c.id || (ssid && cell.ssid !== ssid)) continue
      if (meshOnly && !isMeshRouter(cell.node.type) && !isMeshSatellite(cell.node.type)) continue
      const reach = radiusOf(cell.node) * (meshOnly ? BACKHAUL_RANGE_FACTOR : 1)
      const d = Math.hypot(cell.node.position.x - c.position.x, cell.node.position.y - c.position.y)
      if (d > reach) continue
      const rssi = rssiAt(d, reach)
      if (!pick || rssi > pick.rssi) pick = { cell, rssi }
    }
    return pick
  }
  const link = (c: WifiNode, pick: NonNullable<ReturnType<typeof best>>): WifiLink => {
    const standard = slower(standardOf(c), standardOf(pick.cell.node))
    const own = WIFI_STANDARDS[standard].mbps * signalFactor(pick.rssi)
    return {
      id: wifiLinkId(c.id),
      apId: pick.cell.node.id,
      clientId: c.id,
      standard,
      rssi: pick.rssi,
      mbps: Math.max(1, Math.round(Math.min(own, pick.cell.cap))),
      hops: pick.cell.hops + 1,
    }
  }

  // Repeaters: a repeater joins a cell, then becomes one. One radio serves both sides, so the speed it passes on
  // is half of what it receives.
  // A repeater with a cable has nothing to repeat: it works as an access point on that cable, at the full speed
  // of its generation. Without this its cell stayed dead and everything beside it had no network.
  for (const r of nodes.filter((n) => isWifiRepeater(n.type) && isOn(n) && wired.has(n.id))) {
    cells.set(r.id, { node: r, cap: cellCapacity(r), hops: 0 })
  }
  const pending = nodes.filter((n) => isWifiRepeater(n.type) && isOn(n) && !wired.has(n.id))
  for (let round = 0; round < pending.length + 1; round++) {
    let progressed = false
    for (const r of pending) {
      if (cells.has(r.id)) continue
      const pick = best(r)
      if (!pick) continue
      const l = link(r, pick)
      links.push(l)
      cells.set(r.id, { node: r, cap: l.mbps / 2, hops: l.hops, ssid: pick.cell.ssid })
      progressed = true
    }
    if (!progressed) break
  }

  // Mesh satellites: a satellite with a cable uses it as its backhaul and serves at the full speed of its
  // generation. One without a cable joins the nearest mesh cell over the dedicated backhaul band. At most four
  // satellites join one system; the rest stay unlinked.
  const satellites = nodes.filter((n) => isMeshSatellite(n.type) && isOn(n))
  for (const sat of satellites.filter((n) => wired.has(n.id))) {
    cells.set(sat.id, { node: sat, cap: cellCapacity(sat), hops: 0 })
  }
  const wireless = satellites.filter((n) => !wired.has(n.id))
  let joined = 0
  for (let round = 0; round < wireless.length + 1; round++) {
    let progressed = false
    for (const sat of wireless) {
      if (cells.has(sat.id) || joined >= MESH_MAX_SATELLITES) continue
      const pick = best(sat, true)
      if (!pick) continue
      const l = { ...link(sat, pick), backhaul: true }
      links.push(l)
      const efficiency = hasDedicatedBackhaul(pick.cell.node) && hasDedicatedBackhaul(sat) ? BACKHAUL_EFFICIENCY : SHARED_BACKHAUL_EFFICIENCY
      cells.set(sat.id, { node: sat, cap: Math.round(l.mbps * efficiency), hops: l.hops, ssid: pick.cell.ssid })
      joined++
      progressed = true
    }
    if (!progressed) break
  }

  for (const c of nodes) {
    if (!isWifiClient(c.type) || !isOn(c) || wired.has(c.id)) continue
    const pick = best(c, false, c.config.wifiNetwork)
    if (pick) links.push(link(c, pick))
  }
  return links
}

/** Short text for the link: generation, signal and speed, e.g. "Wi-Fi 6 · -58 dBm · 840 Mbps". */
export function wifiLabel(l: Pick<WifiLink, 'standard' | 'rssi' | 'mbps' | 'backhaul'>): string {
  const gen = WIFI_STANDARDS[l.standard].label.split(' (')[0]
  return `${gen} · ${l.rssi} dBm · ${l.mbps} Mbps${l.backhaul ? ' · backhaul' : ''}`
}

/** The Wi-Fi networks a device can see where it stands, strongest first. */
export function networksAt(nodes: readonly WifiNode[], links: readonly WifiLink[], client: WifiNode): { name: string; rssi: number }[] {
  const ssidOf = new Map<string, string>()
  for (const n of nodes) if ((n.type === 'wifiap' || isMeshRouter(n.type)) && isOn(n) && n.name) ssidOf.set(n.id, n.name)
  // Repeaters and satellites appear in the links after the cell they joined, so one pass is enough.
  for (const l of links) {
    const ssid = ssidOf.get(l.apId)
    const joined = nodes.find((n) => n.id === l.clientId)
    if (ssid && joined && (isWifiRepeater(joined.type) || isMeshSatellite(joined.type))) ssidOf.set(joined.id, ssid)
  }
  const seen = new Map<string, number>()
  for (const n of nodes) {
    const ssid = ssidOf.get(n.id)
    if (!ssid || n.id === client.id) continue
    const d = Math.hypot(n.position.x - client.position.x, n.position.y - client.position.y)
    if (d > radiusOf(n)) continue
    const rssi = rssiAt(d, radiusOf(n))
    if (rssi > (seen.get(ssid) ?? -Infinity)) seen.set(ssid, rssi)
  }
  return [...seen].map(([name, rssi]) => ({ name, rssi })).sort((a, b) => b.rssi - a.rssi)
}
