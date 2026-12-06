// Wireless coverage. An access point reaches every wireless device inside its radius, so those devices need
// no cable. The links are derived from positions on every change instead of being drawn by hand, which is
// also why moving a laptop out of range drops it from the network.
//
// What is modelled: Wi-Fi generation (speed and backwards compatibility), signal strength falling with
// distance, and repeaters that take over a cell's signal and hand it on at half the speed, because a repeater
// has one radio for both directions. Channels, interference, band steering and roaming are left out.

export type WifiStandard = 'wifi4' | 'wifi5' | 'wifi6' | 'wifi6e' | 'wifi7'

interface StandardInfo {
  label: string
  /** Realistic best-case throughput of a typical two-stream device, not the marketing PHY rate. */
  mbps: number
  /** Default radius in canvas pixels: the 5 and 6 GHz bands of newer generations carry less far than 2.4 GHz. */
  radius: number
  band: string
}

export const WIFI_STANDARDS: Record<WifiStandard, StandardInfo> = {
  wifi4: { label: 'Wi-Fi 4 (802.11n)', mbps: 300, radius: 300, band: '2.4 / 5 GHz' },
  wifi5: { label: 'Wi-Fi 5 (802.11ac)', mbps: 867, radius: 260, band: '5 GHz' },
  wifi6: { label: 'Wi-Fi 6 (802.11ax)', mbps: 1200, radius: 260, band: '2.4 / 5 GHz' },
  wifi6e: { label: 'Wi-Fi 6E', mbps: 1800, radius: 220, band: '6 GHz' },
  wifi7: { label: 'Wi-Fi 7 (802.11be)', mbps: 2880, radius: 220, band: '2.4 / 5 / 6 GHz' },
}
const ORDER: WifiStandard[] = ['wifi4', 'wifi5', 'wifi6', 'wifi6e', 'wifi7']

export const WIFI_DEFAULT_RADIUS = WIFI_STANDARDS.wifi6.radius
const REPEATER_RADIUS_FACTOR = 0.7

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
  config: { powered?: boolean; gridOff?: boolean; wifiRadius?: number; wifiStandard?: WifiStandard }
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
}

export const wifiLinkId = (clientId: string): string => `wifi-${clientId}`

export const isWifiClient = (type: string): boolean => WIFI_CLIENTS.has(type)
export const isWifiRepeater = (type: string): boolean => type === 'wifi_repeater'
/** Anything that radiates a cell. */
export const isWifiCell = (type: string): boolean => type === 'wifiap' || isWifiRepeater(type)

export function standardOf(n: Pick<WifiNode, 'type' | 'config'>): WifiStandard {
  if (n.config.wifiStandard) return n.config.wifiStandard
  return DEFAULT_CLIENT_STANDARD[n.type] ?? 'wifi6'
}

export function radiusOf(n: Pick<WifiNode, 'type' | 'config'>): number {
  if (n.config.wifiRadius) return n.config.wifiRadius
  const base = WIFI_STANDARDS[standardOf(n)].radius
  return Math.round(isWifiRepeater(n.type) ? base * REPEATER_RADIUS_FACTOR : base)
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
  const cells = new Map<string, { node: WifiNode; cap: number; hops: number }>()
  for (const ap of nodes.filter((n) => n.type === 'wifiap' && isOn(n))) {
    cells.set(ap.id, { node: ap, cap: WIFI_STANDARDS[standardOf(ap)].mbps, hops: 0 })
  }

  const best = (c: WifiNode) => {
    let pick: { cell: { node: WifiNode; cap: number; hops: number }; rssi: number } | null = null
    for (const cell of cells.values()) {
      if (cell.node.id === c.id) continue
      const d = Math.hypot(cell.node.position.x - c.position.x, cell.node.position.y - c.position.y)
      if (d > radiusOf(cell.node)) continue
      const rssi = rssiAt(d, radiusOf(cell.node))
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
  const pending = nodes.filter((n) => isWifiRepeater(n.type) && isOn(n) && !wired.has(n.id))
  for (let round = 0; round < pending.length + 1; round++) {
    let progressed = false
    for (const r of pending) {
      if (cells.has(r.id)) continue
      const pick = best(r)
      if (!pick) continue
      const l = link(r, pick)
      links.push(l)
      cells.set(r.id, { node: r, cap: l.mbps / 2, hops: l.hops })
      progressed = true
    }
    if (!progressed) break
  }

  for (const c of nodes) {
    if (!isWifiClient(c.type) || !isOn(c) || wired.has(c.id)) continue
    const pick = best(c)
    if (pick) links.push(link(c, pick))
  }
  return links
}

/** Short text for the link: generation, signal and speed, e.g. "Wi-Fi 6 · -58 dBm · 840 Mbps". */
export function wifiLabel(l: Pick<WifiLink, 'standard' | 'rssi' | 'mbps'>): string {
  const gen = WIFI_STANDARDS[l.standard].label.split(' (')[0]
  return `${gen} · ${l.rssi} dBm · ${l.mbps} Mbps`
}
