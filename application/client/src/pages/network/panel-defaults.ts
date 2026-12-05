import type {
  FirewallRule,
  RoutingTableEntry,
  NetworkInterface,
  DhcpConfig,
  DnsConfig,
  DnsRecord,
  ServiceConfig,
} from '../../types/index.ts'

export const SECURITY_ZONES = [
  'Internal',
  'DMZ',
  'External',
  'Management',
  'Guest',
  'Production',
  'Development',
] as const

// Common services the user can switch on with one click
export const SERVICE_CATALOG: { name: string; port: number; protocol: 'tcp' | 'udp' }[] = [
  { name: 'HTTP', port: 80, protocol: 'tcp' },
  { name: 'HTTPS', port: 443, protocol: 'tcp' },
  { name: 'SSH', port: 22, protocol: 'tcp' },
  { name: 'FTP', port: 21, protocol: 'tcp' },
  { name: 'SMTP', port: 25, protocol: 'tcp' },
  { name: 'DNS', port: 53, protocol: 'udp' },
  { name: 'RDP', port: 3389, protocol: 'tcp' },
  { name: 'Telnet', port: 23, protocol: 'tcp' },
]

// ── Blank defaults ───────────────────────────────────────────────────────────
/** The next name in the device's own numbering: eth0 -> eth1, GigabitEthernet0/1 -> GigabitEthernet0/2. */
export function nextInterfaceName(existing: string[]): string {
  const last = existing[existing.length - 1]
  if (!last) return 'eth0'
  const slot = /^(.*?)(\d+)\/(\d+)$/.exec(last)
  if (slot) {
    const [, prefix, module] = slot
    const used = existing
      .map((n) =>
        new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${module}/(\\d+)$`).exec(n),
      )
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => Number(m[1]))
    return `${prefix}${module}/${Math.max(...used) + 1}`
  }
  const plain = /^(.*?)(\d+)$/.exec(last)
  const prefix = plain ? plain[1] : 'eth'
  let n = plain ? Number(plain[2]) + 1 : existing.length
  while (existing.includes(`${prefix}${n}`)) n += 1
  return `${prefix}${n}`
}

/**
 * An address for a second (third, ...) card: the same host number one network further on, because a card on the
 * same network as the first would give the device two routes to one place. Skips networks this device already uses.
 */
export function nextInterfaceAddress(existing: NetworkInterface[]): string {
  const first = existing.find((i) => i.ipAddress && /^\d+\.\d+\.\d+\.\d+$/.test(i.ipAddress))
  if (!first?.ipAddress) return ''
  const [a, b, c, d] = first.ipAddress.split('.').map(Number)
  const taken = new Set(existing.map((i) => i.ipAddress))
  for (let step = 1; step < 255; step += 1) {
    const third = (c + step) % 256
    const candidate = `${a}.${b}.${third}.${d}`
    if (!taken.has(candidate)) return candidate
  }
  return ''
}

/** A locally administered unicast MAC (02:...), different from every card the device already has. */
export function freshMac(existing: NetworkInterface[]): string {
  const used = new Set(existing.map((i) => i.macAddress?.toLowerCase()))
  for (;;) {
    const raw = crypto.getRandomValues(new Uint8Array(5))
    const bytes = Array.from(raw, (v) => v.toString(16).padStart(2, '0'))
    const mac = ['02', ...bytes].join(':')
    if (!used.has(mac)) return mac
  }
}

export function newIface(existing: NetworkInterface[]): NetworkInterface {
  return {
    name: nextInterfaceName(existing.map((i) => i.name)),
    ipAddress: nextInterfaceAddress(existing),
    subnetMask: existing.find((i) => i.subnetMask)?.subnetMask ?? '255.255.255.0',
    macAddress: freshMac(existing),
    status: 'up',
    speed: '1 Gbps',
  }
}

export function newRoute(priority: number): RoutingTableEntry {
  return {
    id: `r-${Date.now()}`,
    destination: '0.0.0.0',
    mask: '0.0.0.0',
    gateway: '',
    interface: 'eth0',
    metric: priority * 10,
    type: 'static',
  }
}

export function newRule(priority: number): FirewallRule {
  return {
    id: `fw-${Date.now()}`,
    priority,
    action: 'allow',
    protocol: 'any',
    srcIp: 'any',
    srcPort: 'any',
    dstIp: 'any',
    dstPort: 'any',
    direction: 'in',
    description: 'New rule',
    enabled: true,
  }
}

export function newService(): ServiceConfig {
  return {
    id: `svc-${Date.now()}`,
    name: 'Custom',
    port: 8080,
    protocol: 'tcp',
    enabled: true,
    description: '',
    version: '',
  }
}

export function defaultDhcp(): DhcpConfig {
  return {
    enabled: true,
    poolStart: '192.168.1.100',
    poolEnd: '192.168.1.200',
    subnetMask: '255.255.255.0',
    gateway: '192.168.1.1',
    dnsServers: '8.8.8.8, 1.1.1.1',
    leaseHours: 24,
  }
}

export function defaultDns(): DnsConfig {
  return { enabled: true, forwarders: '8.8.8.8, 1.1.1.1', records: [] }
}

export function newDnsRecord(): DnsRecord {
  return {
    id: `dns-${Date.now()}`,
    hostname: 'host.example.com',
    type: 'A',
    value: '192.168.1.10',
    ttl: 3600,
  }
}
