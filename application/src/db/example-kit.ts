// Building blocks shared by the example networks: addressing helpers and a small canvas sketch.
// All addresses used with them come from the documentation ranges (RFC 5737) and private ranges.

import type {
  NetworkEdge,
  NetworkInterface,
  NetworkNode,
  NetworkNodeConfig,
  FirewallRule,
  RoutingTableEntry,
} from '../types/index.js';

export const maskOf = (p: number): string =>
  [0, 8, 16, 24].map((s) => String((p >= s + 8 ? 255 : p <= s ? 0 : 256 - 2 ** (8 - (p - s))))).join('.');

let macCounter = 0;
export const resetMacs = (): void => {
  macCounter = 0;
};
const mac = (): string => {
  macCounter += 1;
  const n = macCounter.toString(16).padStart(6, '0');
  return `02:00:5e:${n.slice(0, 2)}:${n.slice(2, 4)}:${n.slice(4, 6)}`;
};

export const iface = (
  name: string,
  ip?: string,
  prefix?: number,
  description?: string,
  speed = '1 Gbps',
): NetworkInterface => ({
  name,
  ...(ip && prefix !== undefined
    ? { ipAddress: ip, subnetMask: maskOf(prefix), cidr: `/${prefix}` }
    : {}),
  macAddress: mac(),
  status: 'up',
  speed,
  ...(description ? { description } : {}),
});

export const route = (
  destination: string,
  prefix: number,
  gateway: string,
  ifaceName: string,
  type: RoutingTableEntry['type'] = 'static',
  metric = 1,
): RoutingTableEntry => ({
  id: `r-${destination}-${prefix}-${ifaceName}`,
  destination,
  mask: maskOf(prefix),
  gateway,
  interface: ifaceName,
  metric,
  type,
});

export const rule = (
  priority: number,
  action: FirewallRule['action'],
  protocol: FirewallRule['protocol'],
  src: string,
  dst: string,
  dstPort: string,
  direction: FirewallRule['direction'],
  description: string,
): FirewallRule => ({
  id: `fw-${priority}`,
  priority,
  action,
  protocol,
  srcIp: src,
  srcPort: 'any',
  dstIp: dst,
  dstPort,
  direction,
  description,
  enabled: true,
});

export class Sketch {
  nodes: NetworkNode[] = [];
  edges: NetworkEdge[] = [];

  constructor(
    private readonly ox: number,
    private readonly oy: number,
  ) {}

  add(
    id: string,
    type: NetworkNode['type'],
    label: string,
    x: number,
    y: number,
    config: NetworkNodeConfig = {},
  ): string {
    this.nodes.push({
      id,
      type,
      label,
      position: { x: this.ox + x, y: this.oy + y },
      config: { hostname: label, ...config },
    });
    return id;
  }

  /** A host with one interface and a default route; without an address it asks DHCP. */
  host(
    id: string,
    type: NetworkNode['type'],
    label: string,
    x: number,
    y: number,
    net: { ip?: string; prefix?: number; gw?: string },
    config: NetworkNodeConfig = {},
  ): string {
    const name = type === 'pc' || type === 'laptop' ? 'Ethernet' : 'eth0';
    return this.add(id, type, label, x, y, {
      interfaces: [iface(name, net.ip, net.prefix)],
      ...(net.ip && net.gw
        ? { routingTable: [route('0.0.0.0', 0, net.gw, name, 'default')] }
        : {}),
      ...config,
    });
  }

  /** An access switch: port 1 is the uplink, the others carry one VLAN and are named after what plugs in. */
  accessSwitch(
    id: string,
    label: string,
    x: number,
    y: number,
    vlan: { id: number; name: string },
    attached: string[],
    config: NetworkNodeConfig = {},
  ): string {
    const names = attached.map((_, i) => `GigabitEthernet0/${i + 2}`);
    return this.add(id, 'switch', label, x, y, {
      interfaces: [
        iface('GigabitEthernet0/1', undefined, undefined, 'Uplink'),
        ...names.map((n, i) => iface(n, undefined, undefined, attached[i])),
      ],
      vlans: [
        { id: 1, name: 'Default', ports: ['GigabitEthernet0/1'], tagged: false },
        { id: vlan.id, name: vlan.name, ports: names, tagged: false },
      ],
      ...config,
    });
  }

  link(a: string, b: string, label?: string, bandwidth = '1 Gbps', latency = '0.2ms'): void {
    this.edges.push({
      id: `e-${a}-${b}`,
      source: a,
      target: b,
      ...(label ? { label } : {}),
      config: { bandwidth, latency, duplex: 'full', status: 'up' },
    });
  }
}

export const service = (name: string, port: number, protocol: 'tcp' | 'udp' = 'tcp', version?: string) => ({
  id: `svc-${name.toLowerCase()}-${port}`,
  name,
  port,
  protocol,
  enabled: true,
  ...(version ? { version } : {}),
});

