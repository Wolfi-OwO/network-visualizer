import type { PacketInfo } from './packet-model.ts'

// Ambient-traffic protocol families a user can independently mute, and how
// much overall traffic each volume level generates (session burst size per
// tick + how fast ticks fire — jittered, not a metronome).
export const AMBIENT_PROTOCOLS = [
  { key: 'dns', label: 'DNS' },
  { key: 'https', label: 'HTTPS' },
  { key: 'sql', label: 'SQL' },
  { key: 'smb', label: 'SMB / Mail' },
  { key: 'mqtt', label: 'MQTT' },
  { key: 'arp', label: 'ARP' },
  { key: 'icmp', label: 'ICMP ping' },
] as const
export type AmbientProtocol = (typeof AMBIENT_PROTOCOLS)[number]['key']
export type TrafficVolume = 'low' | 'medium' | 'high'
export const VOLUME: Record<
  TrafficVolume,
  { minBurst: number; maxBurst: number; minMs: number; maxMs: number }
> = {
  low: { minBurst: 0, maxBurst: 1, minMs: 1800, maxMs: 2600 },
  medium: { minBurst: 1, maxBurst: 2, minMs: 900, maxMs: 1400 },
  high: { minBurst: 2, maxBurst: 4, minMs: 450, maxMs: 850 },
}

// Which "show this traffic" toggle a live packet belongs to, derived from its
// decoded ports/protocol — so the panel filters what's DISPLAYED without changing
// what the simulation generates. DHCP and anything unclassified is always shown.
export function ambientFamily(packet?: PacketInfo, label?: string): AmbientProtocol | undefined {
  if (packet) {
    if (packet.protocol === 'ARP') return 'arp'
    if (packet.l4 === 'ICMP') return 'icmp'
    const ports = [packet.srcPort, packet.dstPort]
    const has = (p: number) => ports.includes(p)
    if (has(53)) return 'dns'
    if (has(3306)) return 'sql'
    if (has(1883)) return 'mqtt'
    if (has(445) || has(143) || has(631)) return 'smb'
    if (has(80) || has(443)) return 'https'
    return undefined // DHCP (67/68) and anything else -> always shown
  }
  if (label) {
    const L = label.toUpperCase()
    if (L.includes('ARP')) return 'arp'
    if (L.includes('ICMP') || L.includes('PING')) return 'icmp'
    if (L.includes('DNS')) return 'dns'
    if (L.includes('SQL')) return 'sql'
    if (L.includes('MQTT')) return 'mqtt'
    if (L.includes('SMB') || L.includes('IMAP') || L.includes('IPP')) return 'smb'
    if (L.includes('HTTP')) return 'https'
  }
  return undefined
}
