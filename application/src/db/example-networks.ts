// Example networks: a home, a company with a DMZ, a public café and the ISP that connects them. They are
// built from code instead of stored, so every user gets the same ones and they can be loaded into the
// canvas at any time. All addresses come from the documentation ranges (RFC 5737) and private ranges,
// so nothing in here points at a real network.

import type {
  NetworkEdge,
  NetworkInterface,
  NetworkNode,
  NetworkNodeConfig,
  NetworkTopology,
  FirewallRule,
  RoutingTableEntry,
} from '../types/index.js';

export type ExampleKey = 'world' | 'home' | 'company' | 'cafe' | 'isp';
type Part = 'home' | 'company' | 'cafe';

export interface ExampleInfo {
  key: ExampleKey;
  name: string;
  description: string;
  /** What the user can try in it, shown on the card. */
  tryThis: string;
}

export const EXAMPLES: ExampleInfo[] = [
  {
    key: 'world',
    name: 'The connected world',
    description:
      'A home, a company with a DMZ and a public café, all reaching the internet through one ISP.',
    tryThis: 'Ping the company web server from the café laptop and watch the firewall decide.',
  },
  {
    key: 'home',
    name: 'Home network',
    description:
      'A router with DHCP and NAT, a mesh system with a satellite, a PC, a NAS and phones on Wi-Fi.',
    tryThis: 'Move a phone out of the mesh range and see its link drop.',
  },
  {
    key: 'company',
    name: 'Company network',
    description:
      'Perimeter firewall, a DMZ with web, mail and VPN, a layer 3 core and separate subnets for users, servers and devices.',
    tryThis: 'Ping from a user PC to the database, then from the DMZ web server to the database.',
  },
  {
    key: 'cafe',
    name: 'Public café',
    description:
      'Guest Wi-Fi on two access points, kept apart from the till and the receipt printer by a firewall rule.',
    tryThis: 'Ping the till from a guest phone and read why it is blocked.',
  },
  {
    key: 'isp',
    name: 'ISP and internet',
    description: 'The provider in the middle, public DNS and a web server, with three customers on the edge.',
    tryThis: 'Look up a name through the public DNS from a customer router.',
  },
];

// ── helpers ──────────────────────────────────────────────────────────────────
const maskOf = (p: number): string =>
  [0, 8, 16, 24].map((s) => String((p >= s + 8 ? 255 : p <= s ? 0 : 256 - 2 ** (8 - (p - s))))).join('.');

let macCounter = 0;
const mac = (): string => {
  macCounter += 1;
  const n = macCounter.toString(16).padStart(6, '0');
  return `02:00:5e:${n.slice(0, 2)}:${n.slice(2, 4)}:${n.slice(4, 6)}`;
};

const iface = (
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

const route = (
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

const rule = (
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

class Sketch {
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

const service = (name: string, port: number, protocol: 'tcp' | 'udp' = 'tcp', version?: string) => ({
  id: `svc-${name.toLowerCase()}-${port}`,
  name,
  port,
  protocol,
  enabled: true,
  ...(version ? { version } : {}),
});

// ── the ISP and the internet ─────────────────────────────────────────────────
// 192.0.2.0/24 and 203.0.113.0/24 are the provider's customer links, 198.51.100.0/24 its public servers.
function buildIsp(s: Sketch): void {
  s.add('isp-core', 'isp', 'ISP Backbone', 0, 0, {
    description: 'Regional provider: carries traffic between its customers and the internet',
    interfaces: [
      iface('to-home', '192.0.2.1', 30, 'Home customer'),
      iface('to-company', '203.0.113.1', 30, 'Business customer'),
      iface('to-cafe', '192.0.2.5', 30, 'Café customer'),
      iface('to-servers', '198.51.100.1', 24, 'Public servers'),
    ],
  });
  s.add('internet', 'www', 'Internet', 0, -380, {
    description: 'Everything beyond the provider',
  });
  s.link('isp-core', 'internet', 'Transit', '10 Gbps', '8ms');
  s.host('pub-dns', 'dns', 'Public DNS', -300, -150, { ip: '198.51.100.53', prefix: 24, gw: '198.51.100.1' }, {
    description: 'Open resolver everyone in the examples uses',
    dns: {
      enabled: true,
      forwarders: '',
      records: [
        { id: 'a1', hostname: 'www.example.com', type: 'A', value: '198.51.100.80', ttl: 300 },
        { id: 'a2', hostname: 'shop.example-co.net', type: 'A', value: '172.16.10.10', ttl: 300 },
      ],
    },
    services: [service('DNS', 53, 'udp')],
  });
  s.host('pub-web', 'server', 'example.com', 300, -150, { ip: '198.51.100.80', prefix: 24, gw: '198.51.100.1' }, {
    osType: 'Linux',
    description: 'A public web server somewhere on the internet',
    services: [service('HTTP', 80), service('HTTPS', 443)],
    webPage: { title: 'Example Domain', body: 'This domain is for use in illustrative examples.' },
  });
  s.link('isp-core', 'pub-dns', '198.51.100.53', '1 Gbps', '1ms');
  s.link('isp-core', 'pub-web', '198.51.100.80', '1 Gbps', '1ms');
}

// ── home ─────────────────────────────────────────────────────────────────────
function buildHome(s: Sketch, stub: boolean): string {
  const gw = s.add('home-gw', 'router', 'Home Router', 0, 0, {
    model: 'Home gateway',
    description: 'Provider router: NAT, firewall and DHCP in one box',
    interfaces: [
      iface('WAN', '192.0.2.2', 30, 'To the provider'),
      iface('LAN', '192.168.1.1', 24, 'Home network'),
    ],
    routingTable: [
      route('0.0.0.0', 0, '192.0.2.1', 'WAN', 'default'),
      route('192.168.1.0', 24, '0.0.0.0', 'LAN', 'connected', 0),
    ],
    dhcp: {
      enabled: true,
      poolStart: '192.168.1.100',
      poolEnd: '192.168.1.199',
      subnetMask: '255.255.255.0',
      gateway: '192.168.1.1',
      dnsServers: '198.51.100.53',
      leaseHours: 24,
    },
  });
  if (stub) return gw;

  s.add('home-mesh', 'mesh_router', 'Mesh Router', 0, 260, {
    description: 'Wired base of the mesh, covers the ground floor',
    wifiStandard: 'wifi6',
  });
  s.add('home-sat', 'mesh_satellite', 'Mesh Satellite', 240, 330, {
    description: 'Upstairs satellite on the dedicated backhaul band',
    wifiStandard: 'wifi6',
  });
  s.link(gw, 'home-mesh', 'LAN', '1 Gbps');
  s.host('home-pc', 'pc', 'Gaming PC', -300, 250, { ip: '192.168.1.10', prefix: 24, gw: '192.168.1.1' }, {
    osType: 'Windows 11',
    description: 'Wired because it plays games',
  });
  s.host('home-nas', 'nas', 'Family NAS', -300, 90, { ip: '192.168.1.20', prefix: 24, gw: '192.168.1.1' }, {
    description: 'Photos and backups',
    services: [service('SMB', 445), service('HTTPS', 443)],
  });
  s.link(gw, 'home-pc', 'LAN 2');
  s.link(gw, 'home-nas', 'LAN 3');
  // Wireless devices have no cable: they join whichever mesh node reaches them and ask DHCP for an address.
  s.host('home-lap1', 'laptop', 'Laptop (living room)', -90, 440, {}, { osType: 'macOS' });
  s.host('home-phone1', 'phone', 'Phone', 90, 440, {}, { osType: 'Android' });
  s.host('home-lap2', 'laptop', 'Laptop (office)', 330, 480, {}, { osType: 'Linux' });
  s.host('home-tv', 'iot', 'Smart TV', 190, 520, {}, { description: 'Streams over Wi-Fi 5', wifiStandard: 'wifi5' });
  s.host('home-printer', 'printer', 'Inkjet printer', -100, 560, {}, { wifiStandard: 'wifi4' });
  return gw;
}

// ── company ──────────────────────────────────────────────────────────────────
function buildCompany(s: Sketch, stub: boolean): string {
  const fw = s.add('co-fw', 'firewall', 'Edge Firewall', 0, 0, {
    model: 'Next-gen firewall',
    description: 'Perimeter: WAN, DMZ and inside zones',
    zone: 'External',
    interfaces: [
      iface('Gi0/0', '203.0.113.2', 30, 'WAN'),
      iface('Gi0/1', '172.16.10.1', 24, 'DMZ'),
      iface('Gi0/2', '10.0.0.1', 30, 'Inside, to the core'),
    ],
    routingTable: [
      route('0.0.0.0', 0, '203.0.113.1', 'Gi0/0', 'default'),
      route('10.10.0.0', 16, '10.0.0.2', 'Gi0/2'),
      route('172.16.10.0', 24, '0.0.0.0', 'Gi0/1', 'connected', 0),
    ],
    firewallRules: [
      rule(1, 'allow', 'tcp', 'any', '172.16.10.10', '80,443', 'in', 'Web from the internet to the DMZ web server'),
      rule(2, 'allow', 'tcp', 'any', '172.16.10.20', '25', 'in', 'Mail from the internet to the DMZ mail server'),
      rule(3, 'allow', 'udp', 'any', '172.16.10.40', '1194', 'in', 'VPN clients'),
      rule(4, 'allow', 'any', '10.10.0.0/16', 'any', 'any', 'out', 'Staff may reach the internet and the DMZ'),
      rule(5, 'deny', 'any', '172.16.10.0/24', '10.10.0.0/16', 'any', 'in', 'The DMZ never starts a connection into the inside'),
      rule(6, 'allow', 'icmp', 'any', 'any', 'any', 'both', 'Ping for diagnosis'),
      rule(7, 'drop', 'any', 'any', 'any', 'any', 'in', 'Default deny'),
    ],
  });
  if (stub) return fw;

  // DMZ: reachable from outside, sealed off from the inside.
  s.accessSwitch('co-dmz', 'SW-DMZ', 0, 220, { id: 100, name: 'DMZ' }, ['Web Server', 'Mail Server', 'VPN Gateway', 'IDS Sensor'], { description: 'DMZ switch', zone: 'DMZ' });
  s.host('co-web', 'server', 'Web Server', -330, 360, { ip: '172.16.10.10', prefix: 24, gw: '172.16.10.1' }, {
    osType: 'Ubuntu Server',
    zone: 'DMZ',
    description: 'The public web shop',
    services: [service('HTTP', 80), service('HTTPS', 443)],
    webPage: { title: 'Example Co. Shop', body: 'Welcome to the shop.' },
  });
  s.host('co-mail', 'mailserver', 'Mail Server', -110, 360, { ip: '172.16.10.20', prefix: 24, gw: '172.16.10.1' }, {
    zone: 'DMZ',
    services: [service('SMTP', 25), service('IMAPS', 993)],
  });
  s.host('co-vpn', 'vpn_gateway', 'VPN Gateway', 110, 360, { ip: '172.16.10.40', prefix: 24, gw: '172.16.10.1' }, {
    zone: 'DMZ',
    description: 'Remote staff connect here',
    services: [service('OpenVPN', 1194, 'udp')],
  });
  s.host('co-ids', 'ids_ips', 'IDS Sensor', 330, 360, { ip: '172.16.10.5', prefix: 24, gw: '172.16.10.1' }, {
    zone: 'DMZ',
    description: 'Watches the DMZ for attacks',
  });
  s.link(fw, 'co-dmz', 'DMZ');
  for (const h of ['co-web', 'co-mail', 'co-vpn', 'co-ids']) s.link('co-dmz', h);

  // Inside: a layer 3 core routes between the user, server and device subnets.
  s.add('co-core', 'l3switch', 'Core L3 Switch', 700, 0, {
    description: 'Routes between the inside VLANs',
    zone: 'Internal',
    interfaces: [
      iface('Vlan1', '10.0.0.2', 30, 'Uplink to the firewall'),
      iface('Vlan10', '10.10.10.1', 24, 'Users'),
      iface('Vlan20', '10.10.20.1', 24, 'Servers'),
      iface('Vlan30', '10.10.30.1', 24, 'Printers and devices'),
    ],
    routingTable: [
      route('0.0.0.0', 0, '10.0.0.1', 'Vlan1', 'default'),
      route('10.10.10.0', 24, '0.0.0.0', 'Vlan10', 'connected', 0),
      route('10.10.20.0', 24, '0.0.0.0', 'Vlan20', 'connected', 0),
      route('10.10.30.0', 24, '0.0.0.0', 'Vlan30', 'connected', 0),
    ],
    vlans: [
      { id: 10, name: 'Users', ports: [], tagged: true },
      { id: 20, name: 'Servers', ports: [], tagged: true },
      { id: 30, name: 'Devices', ports: [], tagged: true },
    ],
  });
  s.link(fw, 'co-core', 'Inside', '10 Gbps', '0.1ms');

  // Users VLAN 10
  s.accessSwitch('co-sw-users', 'SW-Users', 520, 260, { id: 10, name: 'Users' }, ['PC Reception', 'PC Sales', 'PC Support', 'PC Finance', 'Office Wi-Fi'], { zone: 'Internal', description: 'Office floor, VLAN 10' });
  s.link('co-core', 'co-sw-users', 'VLAN 10');
  [
    ['co-pc1', 'PC Reception', 11, 330],
    ['co-pc2', 'PC Sales', 12, 450],
    ['co-pc3', 'PC Support', 13, 570],
    ['co-pc4', 'PC Finance', 14, 690],
  ].forEach(([id, label, host, x]) => {
    s.host(String(id), 'pc', String(label), Number(x) - 100, 470, { ip: `10.10.10.${host}`, prefix: 24, gw: '10.10.10.1' }, { osType: 'Windows 11', zone: 'Internal' });
    s.link('co-sw-users', String(id));
  });
  s.add('co-ap', 'wifiap', 'Office Wi-Fi', 800, 330, { description: 'Staff Wi-Fi, bridges to VLAN 10', wifiStandard: 'wifi6e' });
  s.link('co-sw-users', 'co-ap', 'PoE');
  s.host('co-lap1', 'laptop', 'Laptop (Sales)', 760, 520, { ip: '10.10.10.31', prefix: 24, gw: '10.10.10.1' }, { zone: 'Internal', osType: 'Windows 11' });
  s.host('co-lap2', 'laptop', 'Laptop (Management)', 940, 500, { ip: '10.10.10.32', prefix: 24, gw: '10.10.10.1' }, { zone: 'Internal', osType: 'macOS' });

  // Servers VLAN 20
  s.accessSwitch('co-sw-srv', 'SW-Servers', 1050, 260, { id: 20, name: 'Servers' }, ['Internal DNS', 'DHCP Server', 'Database', 'File Server', 'Backup NAS'], { zone: 'Internal', description: 'Server room, VLAN 20' });
  s.link('co-core', 'co-sw-srv', 'VLAN 20', '10 Gbps');
  const srv = (id: string, type: NetworkNode['type'], label: string, ip: string, x: number, cfg: NetworkNodeConfig) => {
    s.host(id, type, label, x, 470, { ip, prefix: 24, gw: '10.10.20.1' }, { zone: 'Internal', ...cfg });
    s.link('co-sw-srv', id, undefined, '10 Gbps');
  };
  srv('co-dns', 'dns', 'Internal DNS', '10.10.20.5', 930, {
    dns: { enabled: true, forwarders: '198.51.100.53', records: [{ id: 'd1', hostname: 'files.corp.local', type: 'A', value: '10.10.20.11', ttl: 600 }, { id: 'd2', hostname: 'db.corp.local', type: 'A', value: '10.10.20.10', ttl: 600 }] },
    services: [service('DNS', 53, 'udp')],
  });
  srv('co-dhcp', 'dhcp', 'DHCP Server', '10.10.20.6', 1050, {
    dhcp: { enabled: true, poolStart: '10.10.10.100', poolEnd: '10.10.10.200', subnetMask: '255.255.255.0', gateway: '10.10.10.1', dnsServers: '10.10.20.5', leaseHours: 8 },
    services: [service('DHCP', 67, 'udp')],
  });
  srv('co-db', 'database', 'Database', '10.10.20.10', 1170, { services: [service('PostgreSQL', 5432)] });
  srv('co-files', 'fileserver', 'File Server', '10.10.20.11', 1290, { services: [service('SMB', 445)] });
  srv('co-backup', 'nas', 'Backup NAS', '10.10.20.30', 1410, { description: 'Nightly backups of the database and files' });

  // Devices VLAN 30
  s.accessSwitch('co-sw-iot', 'SW-Devices', 1400, 20, { id: 30, name: 'Devices' }, ['Office Printer', 'Door Camera'], { zone: 'Internal', description: 'Printers and cameras, VLAN 30' });
  s.link('co-core', 'co-sw-iot', 'VLAN 30');
  s.host('co-printer', 'printer', 'Office Printer', 1320, 200, { ip: '10.10.30.10', prefix: 24, gw: '10.10.30.1' }, { zone: 'Internal' });
  s.host('co-cam', 'iot', 'Door Camera', 1500, 200, { ip: '10.10.30.20', prefix: 24, gw: '10.10.30.1' }, { zone: 'Internal' });
  s.link('co-sw-iot', 'co-printer');
  s.link('co-sw-iot', 'co-cam');
  return fw;
}

// ── café ─────────────────────────────────────────────────────────────────────
function buildCafe(s: Sketch, stub: boolean): string {
  const gw = s.add('cafe-gw', 'router', 'Café Router', 0, 0, {
    description: 'Splits guests from the till, hands out guest addresses',
    interfaces: [
      iface('WAN', '192.0.2.6', 30, 'To the provider'),
      iface('Guest', '192.168.50.1', 24, 'Guest Wi-Fi'),
      iface('Staff', '192.168.60.1', 24, 'Till and printer'),
    ],
    routingTable: [
      route('0.0.0.0', 0, '192.0.2.5', 'WAN', 'default'),
      route('192.168.50.0', 24, '0.0.0.0', 'Guest', 'connected', 0),
      route('192.168.60.0', 24, '0.0.0.0', 'Staff', 'connected', 0),
    ],
    firewallRules: [
      rule(1, 'deny', 'any', '192.168.50.0/24', '192.168.60.0/24', 'any', 'both', 'Guests never reach the till network'),
      rule(2, 'allow', 'any', '192.168.60.0/24', 'any', 'any', 'out', 'Staff may go anywhere'),
      rule(3, 'allow', 'any', '192.168.50.0/24', 'any', 'any', 'out', 'Guests may reach the internet'),
    ],
    dhcp: {
      enabled: true,
      poolStart: '192.168.50.100',
      poolEnd: '192.168.50.250',
      subnetMask: '255.255.255.0',
      gateway: '192.168.50.1',
      dnsServers: '198.51.100.53',
      leaseHours: 2,
    },
  });
  if (stub) return gw;

  s.add('cafe-ap1', 'wifiap', 'AP Counter', -180, 230, { description: 'Front of the shop', wifiStandard: 'wifi6' });
  s.add('cafe-ap2', 'wifiap', 'AP Terrace', 330, 230, { description: 'Seating at the back and the terrace', wifiStandard: 'wifi6' });
  s.link(gw, 'cafe-ap1', 'Guest');
  s.link(gw, 'cafe-ap2', 'Guest');
  s.host('cafe-till', 'pc', 'Till (POS)', -330, 40, { ip: '192.168.60.10', prefix: 24, gw: '192.168.60.1' }, { osType: 'Linux', description: 'Takes the card payments' });
  s.host('cafe-printer', 'printer', 'Receipt Printer', -330, -140, { ip: '192.168.60.20', prefix: 24, gw: '192.168.60.1' });
  s.link(gw, 'cafe-till', 'Staff');
  s.link(gw, 'cafe-printer', 'Staff');
  // Guests ask DHCP for an address on whichever access point is nearest.
  s.host('cafe-lap1', 'laptop', 'Guest Laptop', -260, 420, {}, { osType: 'Windows 11' });
  s.host('cafe-phone1', 'phone', 'Guest Phone', -90, 450, {}, { osType: 'iOS' });
  s.host('cafe-lap2', 'laptop', 'Guest Laptop 2', 240, 430, {}, { osType: 'macOS' });
  s.host('cafe-phone2', 'phone', 'Guest Phone 2', 400, 450, {}, { osType: 'Android' });
  s.host('cafe-phone3', 'phone', 'Guest Phone 3', 330, 520, {}, { osType: 'Android', wifiStandard: 'wifi5' });
  return gw;
}

// ── composition ──────────────────────────────────────────────────────────────
const ISP_AT = { x: 1500, y: 700 };

function compose(key: ExampleKey, parts: Part[], stubs: Part[] = []): NetworkTopology {
  macCounter = 0;
  const now = Date.now();
  const world = parts.length > 1 || stubs.length > 0;
  const nodes: NetworkNode[] = [];
  const edges: NetworkEdge[] = [];
  const merge = (s: Sketch) => {
    nodes.push(...s.nodes);
    edges.push(...s.edges);
  };

  const isp = new Sketch(ISP_AT.x, ISP_AT.y);
  buildIsp(isp);
  merge(isp);

  const place: Record<Part, { x: number; y: number; build: (s: Sketch, stub: boolean) => string; gw: string; link: [string, string] }> = {
    home: { x: world ? 500 : 1100, y: 1250, build: buildHome, gw: 'home-gw', link: ['192.0.2.1', 'WAN'] },
    company: { x: world ? 2150 : 1100, y: 650, build: buildCompany, gw: 'co-fw', link: ['203.0.113.1', 'Gi0/0'] },
    cafe: { x: world ? 1450 : 1100, y: 1250, build: buildCafe, gw: 'cafe-gw', link: ['192.0.2.5', 'WAN'] },
  };
  for (const p of [...parts, ...stubs]) {
    const where = place[p];
    // Stubs sit in a row below the ISP so they read as "customers", not as networks to explore.
    const stubIndex = stubs.indexOf(p);
    const s = new Sketch(stubIndex >= 0 ? ISP_AT.x - 500 + stubIndex * 500 : where.x, stubIndex >= 0 ? ISP_AT.y + 400 : where.y);
    const gw = where.build(s, stubIndex >= 0);
    merge(s);
    edges.push({
      id: `e-isp-${p}`,
      source: 'isp-core',
      target: gw,
      label: p === 'home' ? '192.0.2.0/30' : p === 'company' ? '203.0.113.0/30' : '192.0.2.4/30',
      config: { bandwidth: p === 'company' ? '1 Gbps' : '500 Mbps', latency: '4ms', duplex: 'full', status: 'up' },
    });
  }

  const meta: Record<ExampleKey, { name: string; description: string }> = {
    world: { name: 'The connected world', description: EXAMPLES[0]?.description ?? '' },
    home: { name: 'Home network', description: EXAMPLES[1]?.description ?? '' },
    company: { name: 'Company network', description: EXAMPLES[2]?.description ?? '' },
    cafe: { name: 'Public café', description: EXAMPLES[3]?.description ?? '' },
    isp: { name: 'ISP and internet', description: EXAMPLES[4]?.description ?? '' },
  };
  return {
    id: `example-${key}`,
    name: meta[key].name,
    description: meta[key].description,
    nodes,
    edges,
    createdAt: now,
    updatedAt: now,
  };
}

export function buildExample(key: ExampleKey): NetworkTopology | null {
  switch (key) {
    case 'world':
      return compose('world', ['home', 'company', 'cafe']);
    case 'home':
      return compose('home', ['home']);
    case 'company':
      return compose('company', ['company']);
    case 'cafe':
      return compose('cafe', ['cafe']);
    case 'isp':
      return compose('isp', [], ['home', 'company', 'cafe']);
    default:
      return null;
  }
}
