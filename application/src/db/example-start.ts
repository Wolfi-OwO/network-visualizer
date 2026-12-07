// The network every new workspace starts with: a company on the left, a medium-voltage power line down the
// middle and three homes on the right, two internet providers on top. Each building has its own transformer,
// so the Realistic difficulty has a working grid from the first second. Addresses are documentation and
// private ranges (RFC 5737, RFC 1918): homes on 10.0.N.0/24, the company on 172.16.0.0/16; the provider names are only labels.

import type { NetworkEdge, NetworkNode, NetworkNodeConfig, NetworkTopology } from '../types/index.js';
import { Sketch, iface, resetMacs, route, rule, service } from './example-kit.js';

type PowerNodeType = 'transformer' | 'breaker' | 'pdu' | 'ups' | 'generator' | 'solar' | 'power_grid';

/** Collects power nodes and lines next to a sketch, so every consumer ends up on a PDU. */
class Grid {
  nodes: NetworkNode[] = [];
  edges: NetworkEdge[] = [];

  node(id: string, type: PowerNodeType, label: string, x: number, y: number, power: NetworkNodeConfig['power']): string {
    this.nodes.push({ id, type, label, position: { x, y }, config: { hostname: label, power } });
    return id;
  }

  line(a: string, b: string, lengthM?: number): void {
    this.edges.push({
      id: `pe-${a}-${b}`,
      source: a,
      target: b,
      config: { medium: 'power', ...(lengthM ? { lengthM } : {}) },
    });
  }

  /** Feeds every consumer of a sketch from one of the given PDUs, keeping the strips level. */
  feed(consumers: NetworkNode[], pdus: string[]): void {
    const draw = new Map(pdus.map((p) => [p, 0]));
    for (const c of consumers) {
      const w = WATTS[c.type] ?? 0;
      const pdu = [...draw.entries()].sort((a, b) => a[1] - b[1])[0]?.[0] as string;
      draw.set(pdu, (draw.get(pdu) ?? 0) + w);
      this.line(pdu, c.id);
    }
  }
}

/** The same typical draw the power model assumes, so the PDUs here are sized for what they carry. */
const WATTS: Partial<Record<NetworkNode['type'], number>> = {
  router: 40, l3switch: 80, switch: 45, firewall: 90, ids_ips: 120, vpn_gateway: 60, wifiap: 15,
  mesh_router: 28, mesh_satellite: 16, load_balancer: 150, proxy: 120, server: 350, dns: 60, dhcp: 40,
  mailserver: 250, fileserver: 300, database: 400, nas: 80, pc: 180, printer: 50, iot: 5,
};
const NEEDS_MAINS = (n: NetworkNode): boolean => (WATTS[n.type] ?? 0) > 0;

// ── the providers ────────────────────────────────────────────────────────────
// Magenta: 192.0.2.0/30 and .4/30 (two homes), 203.0.113.0/30 (the company), public servers 198.51.100.0/24.
// A1: 203.0.113.8/30 (one home), 203.0.113.4/30 (the company's backup line). They peer on 203.0.113.12/30.
function buildProviders(s: Sketch): void {
  s.add('internet', 'www', 'Internet', 0, 0, { description: 'Everything beyond the two providers' });
  s.add('isp-magenta', 'isp', 'ISP Magenta', -520, 420, {
    description: 'Provider of two homes and the company',
    interfaces: [
      iface('to-home-1', '192.0.2.1', 30, 'Home 1'),
      iface('to-home-3', '192.0.2.5', 30, 'Home 3'),
      iface('to-company', '203.0.113.1', 30, 'Company, main line'),
      iface('to-servers', '198.51.100.1', 24, 'Public servers'),
      iface('peering', '203.0.113.13', 30, 'Peering with A1'),
    ],
    routingTable: [
      route('203.0.113.4', 30, '203.0.113.14', 'peering'),
      route('203.0.113.8', 30, '203.0.113.14', 'peering'),
    ],
  });
  s.add('isp-a1', 'isp', 'ISP A1', 520, 420, {
    description: 'Provider of one home and the company backup line',
    interfaces: [
      iface('to-home-2', '203.0.113.9', 30, 'Home 2'),
      iface('to-company', '203.0.113.5', 30, 'Company, backup line'),
      iface('peering', '203.0.113.14', 30, 'Peering with Magenta'),
    ],
    routingTable: [
      route('192.0.2.0', 30, '203.0.113.13', 'peering'),
      route('192.0.2.4', 30, '203.0.113.13', 'peering'),
      route('203.0.113.0', 30, '203.0.113.13', 'peering'),
      route('198.51.100.0', 24, '203.0.113.13', 'peering'),
    ],
  });
  s.link('isp-magenta', 'internet', 'Transit', '10 Gbps', '6ms');
  s.link('isp-a1', 'internet', 'Transit', '10 Gbps', '7ms');
  s.link('isp-magenta', 'isp-a1', 'Peering', '10 Gbps', '2ms');
  s.host('pub-dns', 'dns', 'Public DNS', -820, 120, { ip: '198.51.100.53', prefix: 24, gw: '198.51.100.1' }, {
    description: 'Open resolver the whole neighbourhood uses',
    dns: {
      enabled: true,
      forwarders: '',
      records: [
        { id: 'a1', hostname: 'www.example.com', type: 'A', value: '198.51.100.80', ttl: 300 },
        { id: 'a2', hostname: 'shop.example-co.net', type: 'A', value: '172.16.10.10', ttl: 300 },
        { id: 'a3', hostname: 'youtube.com', type: 'A', value: '198.51.100.90', ttl: 300 },
        { id: 'a4', hostname: 'iot.example.com', type: 'A', value: '198.51.100.100', ttl: 300 },
      ],
    },
    services: [service('DNS', 53, 'udp')],
  });
  s.host('pub-web', 'server', 'example.com', -820, 720, { ip: '198.51.100.80', prefix: 24, gw: '198.51.100.1' }, {
    osType: 'Linux',
    description: 'A public web server somewhere on the internet',
    services: [service('HTTP', 80), service('HTTPS', 443)],
    webPage: { title: 'Example Domain', body: 'This domain is for use in illustrative examples.' },
  });
  s.host('pub-video', 'server', 'youtube.com', -880, 420, { ip: '198.51.100.90', prefix: 24, gw: '198.51.100.1' }, {
    osType: 'Linux',
    description: 'A video platform: the smart TVs and laptops stream from here',
    services: [service('HTTPS', 443), service('QUIC', 443, 'udp')],
    webPage: { title: 'Video platform', body: 'Watch videos in the browser.' },
  });
  s.host('pub-iot', 'server', 'iot.example.com', -520, 820, { ip: '198.51.100.100', prefix: 24, gw: '198.51.100.1' }, {
    osType: 'Linux',
    description: 'Cloud of the smart-home vendor: the only machine here that runs an MQTT broker',
    services: [service('MQTT', 1883), service('MQTT over TLS', 8883), service('HTTPS', 443)],
  });
  s.link('isp-magenta', 'pub-video', '198.51.100.90', '10 Gbps', '1ms');
  s.link('isp-magenta', 'pub-iot', '198.51.100.100', '1 Gbps', '1ms');
  s.link('isp-magenta', 'pub-dns', '198.51.100.53', '1 Gbps', '1ms');
  s.link('isp-magenta', 'pub-web', '198.51.100.80', '1 Gbps', '1ms');
}

// ── homes ────────────────────────────────────────────────────────────────────
interface HomeSpec {
  key: string;
  label: string;
  wan: { ip: string; gw: string; upstream: string; link: string };
  lan: string; // 192.168.N
  /** Where the power block sits relative to the house, towards the line on the left. */
}

function homeRouter(s: Sketch, h: HomeSpec, description: string): string {
  const id = `${h.key}-router`;
  s.add(id, 'router', 'Home Router', 600, 0, {
    model: 'Provider gateway',
    description,
    interfaces: [
      iface('WAN', h.wan.ip, 30, `To ${h.wan.upstream}`),
      iface('LAN', `${h.lan}.1`, 24, 'Home network'),
    ],
    routingTable: [
      route('0.0.0.0', 0, h.wan.gw, 'WAN', 'default'),
      route(`${h.lan}.0`, 24, '0.0.0.0', 'LAN', 'connected', 0),
    ],
    dhcp: {
      enabled: true,
      poolStart: `${h.lan}.100`,
      poolEnd: `${h.lan}.199`,
      subnetMask: '255.255.255.0',
      gateway: `${h.lan}.1`,
      dnsServers: '198.51.100.53',
      leaseHours: 24,
    },
  });
  return id;
}

/** Places Wi-Fi devices on a ring around a point, so every one of them sits well inside the cell. */
function ring(
  s: Sketch,
  cx: number,
  cy: number,
  r: number,
  items: Array<[string, NetworkNode['type'], string, NetworkNodeConfig?]>,
  start = 20,
  span = 360,
): string[] {
  // A full circle spreads the items evenly; an arc puts the first and last item on its two ends.
  const step = span >= 360 ? span / items.length : span / Math.max(items.length - 1, 1);
  return items.map(([id, type, label, cfg], i) => {
    const angle = ((start + step * i) * Math.PI) / 180;
    // (cx, cy) is the access point's card centre; a card is about 130 x 40 px, so shift to its top-left corner.
    return s.host(id, type, label, Math.round(cx + Math.cos(angle) * r - 65), Math.round(cy + Math.sin(angle) * r - 20), {}, cfg ?? {});
  });
}

/** Home 1: the plain home. One provider router, one access point, wired PC and a few smart things. */
function buildHomePlain(s: Sketch, h: HomeSpec): void {
  const gw = homeRouter(s, h, 'Provider router: NAT, firewall and DHCP in one box');
  s.add('h1-ap', 'wifiap', 'Wi-Fi Box', 600, 360, { description: 'The provider box has Wi-Fi, drawn as its own device', wifiStandard: 'wifi5', wifiRadius: 340 });
  s.link(gw, 'h1-ap', 'LAN');
  s.host('h1-pc', 'pc', 'Desktop PC', 200, 160, { ip: '10.0.1.10', prefix: 24, gw: '10.0.1.1' }, { osType: 'Windows 11', description: 'Wired to the router' });
  s.link(gw, 'h1-pc', 'LAN 2');
  ring(s, 665, 380, 260, [
    ['h1-laptop', 'laptop', 'Laptop', { osType: 'macOS' }],
    ['h1-phone1', 'phone', 'Phone (parents)', { osType: 'Android' }],
    ['h1-phone2', 'phone', 'Phone (kid)', { osType: 'iOS' }],
    ['h1-tv', 'iot', 'Smart TV', { description: 'Streams over Wi-Fi', wifiStandard: 'wifi5' }],
    ['h1-printer', 'printer', 'Inkjet printer', { wifiStandard: 'wifi4' }],
    ['h1-plug', 'iot', 'Smart Plug', { description: 'Switches the living room lamp', wifiStandard: 'wifi4' }],
    ['h1-thermo', 'iot', 'Thermostat', { description: 'Reports the room temperature every minute', wifiStandard: 'wifi4' }],
    ['h1-bell', 'iot', 'Video Doorbell', { description: 'Streams to the phone when someone rings', wifiStandard: 'wifi5' }],
  ]);
}

/** Home 2: a mesh system with two satellites, a NAS and a house full of smart devices. */
function buildHomeMesh(s: Sketch, h: HomeSpec): void {
  const gw = homeRouter(s, h, 'Provider router in bridge mode for the mesh below it');
  s.add('h2-mesh', 'mesh_router', 'Mesh Router', 600, 400, { description: 'Wired base of the mesh', wifiStandard: 'wifi6', wifiRadius: 420 });
  s.add('h2-sat1', 'mesh_satellite', 'Satellite (upstairs)', 200, 680, { description: 'On the dedicated backhaul band', wifiStandard: 'wifi6', wifiRadius: 340 });
  s.add('h2-sat2', 'mesh_satellite', 'Satellite (garden)', 1000, 680, { description: 'Covers the terrace', wifiStandard: 'wifi6', wifiRadius: 340 });
  s.link(gw, 'h2-mesh', 'LAN');
  // The wired devices stay above the router so no Wi-Fi card ever lands on them.
  s.host('h2-pc', 'pc', 'Workstation', 150, -120, { ip: '10.0.2.10', prefix: 24, gw: '10.0.2.1' }, { osType: 'Linux' });
  s.host('h2-nas', 'nas', 'Family NAS', 1050, -120, { ip: '10.0.2.20', prefix: 24, gw: '10.0.2.1' }, {
    description: 'Photos and backups',
    services: [service('SMB', 445), service('HTTPS', 443)],
  });
  s.host('h2-hub', 'iot', 'Smart Home Hub', 380, -120, { ip: '10.0.2.30', prefix: 24, gw: '10.0.2.1' }, {
    description: 'Talks to the lights and sensors, wired for reliability',
  });
  s.link(gw, 'h2-pc', 'LAN 2');
  s.link(gw, 'h2-nas', 'LAN 3');
  s.link(gw, 'h2-hub', 'LAN 4');
  // Living room: the upper half of the mesh router's cell. Each satellite then serves the side facing away from it.
  ring(s, 665, 420, 300, [
    ['h2-laptop1', 'laptop', 'Laptop (living room)', { osType: 'Windows 11' }],
    ['h2-speaker', 'iot', 'Smart Speaker', { wifiStandard: 'wifi5' }],
    ['h2-tv', 'iot', 'Smart TV', { description: 'Streams over Wi-Fi 6', wifiStandard: 'wifi6' }],
    ['h2-vacuum', 'iot', 'Robot Vacuum', { description: 'Maps the ground floor', wifiStandard: 'wifi4' }],
    ['h2-phone1', 'phone', 'Phone', { osType: 'Android' }],
  ], 200, 140);
  ring(s, 265, 700, 250, [
    ['h2-laptop2', 'laptop', 'Laptop (office)', { osType: 'Linux' }],
    ['h2-lights', 'iot', 'Light Strip', { description: 'Colour lights upstairs', wifiStandard: 'wifi4' }],
    ['h2-sensor', 'iot', 'Window Sensor', { description: 'Reports open or closed', wifiStandard: 'wifi4' }],
  ], 100, 160);
  ring(s, 1065, 700, 250, [
    ['h2-fridge', 'iot', 'Smart Fridge', { description: 'Sends a message when the door stays open', wifiStandard: 'wifi5' }],
    ['h2-camera', 'iot', 'Garden Camera', { description: 'Motion clips to the NAS', wifiStandard: 'wifi5' }],
    ['h2-phone2', 'phone', 'Phone (terrace)', { osType: 'iOS' }],
  ], 280, 160);
}

/** Home 3: a wired home office with its own solar panels and a battery, plus a smart home bridge. */
function buildHomeOffice(s: Sketch, h: HomeSpec): void {
  const gw = homeRouter(s, h, 'Provider router, cabled to a switch for the office');
  s.add('h3-sw', 'switch', 'Office Switch', 600, 260, { description: 'Cabled office, one port per desk' });
  s.link(gw, 'h3-sw', 'LAN');
  s.host('h3-pc1', 'pc', 'Desk PC 1', 240, 220, { ip: '10.0.3.11', prefix: 24, gw: '10.0.3.1' }, { osType: 'Windows 11' });
  s.host('h3-pc2', 'pc', 'Desk PC 2', 240, 400, { ip: '10.0.3.12', prefix: 24, gw: '10.0.3.1' }, { osType: 'Linux' });
  s.host('h3-printer', 'printer', 'Office Printer', 960, 220, { ip: '10.0.3.30', prefix: 24, gw: '10.0.3.1' }, {});
  s.host('h3-bridge', 'iot', 'Smart Home Bridge', 960, 400, { ip: '10.0.3.40', prefix: 24, gw: '10.0.3.1' }, {
    description: 'Bridges the Zigbee sensors to the network',
  });
  for (const id of ['h3-pc1', 'h3-pc2', 'h3-printer', 'h3-bridge']) s.link('h3-sw', id);
  s.add('h3-ap', 'wifiap', 'Access Point', 600, 600, { description: 'Ceiling access point, powered through the switch', wifiStandard: 'wifi6e', wifiRadius: 340 });
  s.link('h3-sw', 'h3-ap', 'PoE');
  ring(s, 665, 620, 260, [
    ['h3-laptop', 'laptop', 'Laptop', { osType: 'macOS' }],
    ['h3-phone', 'phone', 'Phone', { osType: 'iOS' }],
    ['h3-door', 'iot', 'Smart Lock', { description: 'Front door', wifiStandard: 'wifi4' }],
    ['h3-meter', 'iot', 'Energy Meter', { description: 'Reads the solar yield and the house draw', wifiStandard: 'wifi4' }],
    ['h3-blinds', 'iot', 'Smart Blinds', { wifiStandard: 'wifi4' }],
    ['h3-tv', 'iot', 'Smart TV', { wifiStandard: 'wifi6' }],
  ]);
}

// ── the company ──────────────────────────────────────────────────────────────
function buildCompany(s: Sketch): void {
  // Edge router with the main line to Magenta and a backup line to A1.
  s.add('co-router', 'router', 'Edge Router', 1500, 0, {
    model: 'Dual-WAN edge router',
    description: 'Main line to Magenta, backup line to A1',
    interfaces: [
      iface('WAN-Magenta', '203.0.113.2', 30, 'Main line'),
      iface('WAN-A1', '203.0.113.6', 30, 'Backup line'),
      iface('LAN', '172.16.255.1', 30, 'To the firewall'),
    ],
    routingTable: [
      route('0.0.0.0', 0, '203.0.113.1', 'WAN-Magenta', 'default', 1),
      route('0.0.0.0', 0, '203.0.113.5', 'WAN-A1', 'default', 10),
      route('172.16.10.0', 24, '172.16.255.2', 'LAN'),
      route('172.16.16.0', 20, '172.16.255.2', 'LAN'),
    ],
  });
  s.add('co-fw', 'firewall', 'Perimeter Firewall', 1500, 300, {
    model: 'Next-gen firewall',
    description: 'Three zones: outside, DMZ and inside',
    zone: 'External',
    interfaces: [
      iface('Gi0/0', '172.16.255.2', 30, 'Outside, to the edge router'),
      iface('Gi0/1', '172.16.10.1', 24, 'DMZ'),
      iface('Gi0/2', '172.16.0.1', 30, 'Inside, to the core'),
    ],
    routingTable: [
      route('0.0.0.0', 0, '172.16.255.1', 'Gi0/0', 'default'),
      route('172.16.16.0', 20, '172.16.0.2', 'Gi0/2'),
      route('172.16.10.0', 24, '0.0.0.0', 'Gi0/1', 'connected', 0),
    ],
    firewallRules: [
      rule(1, 'allow', 'tcp', 'any', '172.16.10.10', '80,443', 'in', 'Web traffic goes to the load balancer address only'),
      rule(2, 'allow', 'tcp', 'any', '172.16.10.20', '25', 'in', 'Mail from the internet to the DMZ mail server'),
      rule(3, 'allow', 'udp', 'any', '172.16.10.40', '1194', 'in', 'VPN clients'),
      rule(4, 'allow', 'any', '172.16.16.0/20', 'any', 'any', 'out', 'Staff may reach the internet and the DMZ'),
      rule(5, 'deny', 'any', '172.16.10.0/24', '172.16.16.0/20', 'any', 'in', 'The DMZ never starts a connection into the inside'),
      rule(6, 'allow', 'icmp', 'any', 'any', 'any', 'both', 'Ping for diagnosis'),
      rule(7, 'drop', 'any', 'any', 'any', 'any', 'in', 'Default deny'),
    ],
  });
  s.link('co-router', 'co-fw', 'Outside', '10 Gbps', '0.1ms');

  // DMZ: a load balancer in front of two web servers, a proxy, mail, VPN and an IDS.
  s.accessSwitch('co-dmz', 'SW-DMZ', 300, 620, { id: 100, name: 'DMZ' }, ['Load Balancer', 'Reverse Proxy', 'Mail Server', 'VPN Gateway', 'IDS Sensor'], { description: 'DMZ switch', zone: 'DMZ' });
  s.link('co-fw', 'co-dmz', 'DMZ', '10 Gbps');
  s.host('co-lb', 'load_balancer', 'Load Balancer', -300, 960, { ip: '172.16.10.10', prefix: 24, gw: '172.16.10.1' }, {
    zone: 'DMZ',
    description: 'The public address of the shop, spreads requests over two web servers',
    services: [service('HTTP', 80), service('HTTPS', 443)],
  });
  s.host('co-web1', 'server', 'Web Server 1', -450, 1300, { ip: '172.16.10.11', prefix: 24, gw: '172.16.10.1' }, {
    osType: 'Ubuntu Server',
    zone: 'DMZ',
    description: 'Shop front end, first replica',
    services: [service('HTTP', 80), service('HTTPS', 443)],
    webPage: { title: 'Example Co. Shop', body: 'Welcome to the shop.' },
  });
  s.host('co-web2', 'server', 'Web Server 2', -150, 1300, { ip: '172.16.10.12', prefix: 24, gw: '172.16.10.1' }, {
    osType: 'Ubuntu Server',
    zone: 'DMZ',
    description: 'Shop front end, second replica',
    services: [service('HTTP', 80), service('HTTPS', 443)],
    webPage: { title: 'Example Co. Shop', body: 'Welcome to the shop.' },
  });
  s.host('co-proxy', 'proxy', 'Reverse Proxy', 60, 960, { ip: '172.16.10.30', prefix: 24, gw: '172.16.10.1' }, { zone: 'DMZ', description: 'Terminates TLS and filters requests' });
  s.host('co-mail', 'mailserver', 'Mail Server', 360, 960, { ip: '172.16.10.20', prefix: 24, gw: '172.16.10.1' }, {
    zone: 'DMZ',
    services: [service('SMTP', 25), service('IMAPS', 993)],
  });
  s.host('co-vpn', 'vpn_gateway', 'VPN Gateway', 660, 960, { ip: '172.16.10.40', prefix: 24, gw: '172.16.10.1' }, {
    zone: 'DMZ',
    description: 'Remote staff connect here',
    services: [service('OpenVPN', 1194, 'udp')],
  });
  s.host('co-ids', 'ids_ips', 'IDS Sensor', 960, 960, { ip: '172.16.10.5', prefix: 24, gw: '172.16.10.1' }, { zone: 'DMZ', description: 'Watches the DMZ for attacks' });
  for (const h of ['co-lb', 'co-proxy', 'co-mail', 'co-vpn', 'co-ids']) s.link('co-dmz', h);
  s.link('co-lb', 'co-web1', 'Pool');
  s.link('co-lb', 'co-web2', 'Pool');

  // Inside: a layer 3 core with a users subnet and a servers subnet.
  s.add('co-core', 'l3switch', 'Core L3 Switch', 2300, 620, {
    description: 'Routes between the two inside subnets',
    zone: 'Internal',
    interfaces: [
      iface('Vlan1', '172.16.0.2', 30, 'Uplink to the firewall'),
      iface('Vlan10', '172.16.20.1', 24, 'Users'),
      iface('Vlan20', '172.16.30.1', 24, 'Servers'),
    ],
    routingTable: [
      route('0.0.0.0', 0, '172.16.0.1', 'Vlan1', 'default'),
      route('172.16.20.0', 24, '0.0.0.0', 'Vlan10', 'connected', 0),
      route('172.16.30.0', 24, '0.0.0.0', 'Vlan20', 'connected', 0),
    ],
    dhcpRelay: true,
    vlans: [
      { id: 10, name: 'Users', ports: [], tagged: true },
      { id: 20, name: 'Servers', ports: [], tagged: true },
    ],
  });
  s.link('co-fw', 'co-core', 'Inside', '10 Gbps', '0.1ms');

  s.accessSwitch('co-sw-users', 'SW-Users', 1900, 960, { id: 10, name: 'Users' }, ['PC Reception', 'PC Sales', 'PC Support', 'PC Finance', 'Office Wi-Fi'], { zone: 'Internal', description: 'Office floor, VLAN 10' });
  s.link('co-core', 'co-sw-users', 'VLAN 10');
  [
    ['co-pc1', 'PC Reception', 11],
    ['co-pc2', 'PC Sales', 12],
    ['co-pc3', 'PC Support', 13],
    ['co-pc4', 'PC Finance', 14],
  ].forEach(([id, label, host], i) => {
    s.host(String(id), 'pc', String(label), 1400 + i * 230, 1300, { ip: `172.16.20.${host}`, prefix: 24, gw: '172.16.20.1' }, { osType: 'Windows 11', zone: 'Internal' });
    s.link('co-sw-users', String(id));
  });
  s.add('co-ap', 'wifiap', 'Office Wi-Fi', 2400, 1250, { description: 'Staff Wi-Fi, bridges to VLAN 10', wifiStandard: 'wifi6e', wifiRadius: 340 });
  s.link('co-sw-users', 'co-ap', 'PoE');
  s.host('co-lap1', 'laptop', 'Laptop (Sales)', 2300, 1520, { ip: '172.16.20.31', prefix: 24, gw: '172.16.20.1' }, { zone: 'Internal', osType: 'Windows 11' });
  s.host('co-lap2', 'laptop', 'Laptop (Management)', 2560, 1500, { ip: '172.16.20.32', prefix: 24, gw: '172.16.20.1' }, { zone: 'Internal', osType: 'macOS' });
  s.host('co-printer', 'printer', 'Office Printer', 1900, 1520, { ip: '172.16.20.40', prefix: 24, gw: '172.16.20.1' }, { zone: 'Internal' });
  s.link('co-sw-users', 'co-printer');

  s.accessSwitch('co-sw-srv', 'SW-Servers', 3000, 960, { id: 20, name: 'Servers' }, ['Internal DNS', 'DHCP Server', 'Database', 'File Server', 'Backup NAS'], { zone: 'Internal', description: 'Server room, VLAN 20' });
  s.link('co-core', 'co-sw-srv', 'VLAN 20', '10 Gbps');
  const srv = (id: string, type: NetworkNode['type'], label: string, ip: string, x: number, cfg: NetworkNodeConfig) => {
    s.host(id, type, label, x, 1300, { ip, prefix: 24, gw: '172.16.30.1' }, { zone: 'Internal', ...cfg });
    s.link('co-sw-srv', id, undefined, '10 Gbps');
  };
  srv('co-dns', 'dns', 'Internal DNS', '172.16.30.5', 2680, {
    dns: {
      enabled: true,
      forwarders: '198.51.100.53',
      records: [
        { id: 'd1', hostname: 'files.corp.local', type: 'A', value: '172.16.30.11', ttl: 600 },
        { id: 'd2', hostname: 'db.corp.local', type: 'A', value: '172.16.30.10', ttl: 600 },
      ],
    },
    services: [service('DNS', 53, 'udp')],
  });
  srv('co-dhcp', 'dhcp', 'DHCP Server', '172.16.30.6', 2910, {
    dhcp: { enabled: true, poolStart: '172.16.20.100', poolEnd: '172.16.20.200', subnetMask: '255.255.255.0', gateway: '172.16.20.1', dnsServers: '172.16.30.5', leaseHours: 8 },
    services: [service('DHCP', 67, 'udp')],
  });
  srv('co-db', 'database', 'Database', '172.16.30.10', 3140, { services: [service('PostgreSQL', 5432)] });
  srv('co-files', 'fileserver', 'File Server', '172.16.30.11', 3370, { services: [service('SMB', 445)] });
  srv('co-backup', 'nas', 'Backup NAS', '172.16.30.30', 3600, { description: 'Nightly backups of the database and the files' });
}

// ── power ────────────────────────────────────────────────────────────────────
/**
 * One power plant and a substation feed a medium-voltage line that runs down the middle. Each pylon
 * is a line switch with a tap to one building, and each building steps the voltage down in its own
 * transformer before a breaker, a UPS or battery and PDUs hand it to the devices.
 */
function buildPower(g: Grid, providerHosts: NetworkNode[], company: NetworkNode[], homes: Array<{ key: string; ox: number; oy: number; nodes: NetworkNode[] }>): void {
  const LINE_X = 4000;
  g.node('pw-plant', 'power_grid', 'Power plant (110 kV)', LINE_X, 3000, { from: 'hv', capacityW: 5_000_000 });
  g.node('pw-substation', 'transformer', 'Substation (110 kV to 20 kV)', LINE_X, 2700, { from: 'hv', to: 'mv' });
  g.line('pw-plant', 'pw-substation', 12_000);

  const pylons: Array<[string, number]> = [['pw-p4', 2300], ['pw-p3', 1100], ['pw-p2', 600], ['pw-p1', 150], ['pw-p0', -650]];
  let previous = 'pw-substation';
  for (const [id, y] of pylons) {
    g.node(id, 'breaker', `Pylon ${id.slice(-1)} (line switch)`, LINE_X, y, { ratingW: 2_000_000 });
    g.line(previous, id, 900);
    previous = id;
  }

  // The providers' public servers stand in a data centre, which hangs on the same line at the last pylon.
  g.node('pw-dc-xfmr', 'transformer', 'Data centre transformer (20 kV to 400 V)', 3550, -700, { from: 'mv', to: 'lv' });
  g.node('pw-dc-pdu', 'pdu', 'Data centre PDU', 3350, -700, { ratingW: 3_000 });
  g.line('pw-p0', 'pw-dc-xfmr', 300);
  g.line('pw-dc-xfmr', 'pw-dc-pdu');
  g.feed(providerHosts.filter(NEEDS_MAINS), ['pw-dc-pdu']);

  // The company: a transformer station, a main breaker with a diesel backup, a UPS and a PDU per zone.
  g.node('pw-co-xfmr', 'transformer', 'Company transformer (20 kV to 400 V)', 3550, 20, { from: 'mv', to: 'lv' });
  g.node('pw-co-brk', 'breaker', 'Main breaker', 3550, 220, { ratingW: 8_000 });
  g.node('pw-co-gen', 'generator', 'Backup diesel generator', 3800, 220, { capacityW: 8_000 });
  g.node('pw-co-ups', 'ups', 'Server room UPS', 3550, 420, { ratingW: 6_000, batteryWh: 3_000, chargePercent: 100 });
  g.line('pw-p1', 'pw-co-xfmr', 400);
  g.line('pw-co-xfmr', 'pw-co-brk');
  g.line('pw-co-gen', 'pw-co-brk');
  g.line('pw-co-brk', 'pw-co-ups');
  const coPdus = [
    g.node('pw-co-pdu-dmz', 'pdu', 'PDU DMZ', 300, 520, { ratingW: 3_000 }),
    g.node('pw-co-pdu-users', 'pdu', 'PDU Users', 2000, 820, { ratingW: 3_000 }),
    g.node('pw-co-pdu-srv', 'pdu', 'PDU Servers', 3100, 820, { ratingW: 3_000 }),
  ];
  for (const p of coPdus) g.line('pw-co-ups', p);
  const dmzIds = new Set(['co-dmz', 'co-lb', 'co-web1', 'co-web2', 'co-proxy', 'co-mail', 'co-vpn', 'co-ids', 'co-router', 'co-fw']);
  const userIds = new Set(['co-core', 'co-sw-users', 'co-pc1', 'co-pc2', 'co-pc3', 'co-pc4', 'co-ap', 'co-printer']);
  const needing = company.filter(NEEDS_MAINS);
  g.feed(needing.filter((n) => dmzIds.has(n.id)), [coPdus[0] as string]);
  g.feed(needing.filter((n) => userIds.has(n.id)), [coPdus[1] as string]);
  g.feed(needing.filter((n) => !dmzIds.has(n.id) && !userIds.has(n.id)), [coPdus[2] as string]);

  // The homes: a pole transformer, a breaker and one PDU each; home 3 adds solar panels and a battery.
  const taps: Record<string, string> = { h1: 'pw-p1', h2: 'pw-p3', h3: 'pw-p4' };
  for (const h of homes) {
    const x = h.ox - 450;
    g.node(`pw-${h.key}-xfmr`, 'transformer', `Home ${h.key.slice(1)} transformer (20 kV to 230 V)`, x, h.oy + 200, { from: 'mv', to: 'lv' });
    g.node(`pw-${h.key}-brk`, 'breaker', 'House breaker', x + 220, h.oy + 200, { ratingW: 4_000 });
    g.node(`pw-${h.key}-pdu`, 'pdu', 'House PDU', x + 440, h.oy + 200, { ratingW: 3_000 });
    g.line(taps[h.key] as string, `pw-${h.key}-xfmr`, 150);
    g.line(`pw-${h.key}-xfmr`, `pw-${h.key}-brk`);
    if (h.key === 'h3') {
      g.node('pw-h3-solar', 'solar', 'Roof solar panels', x + 220, h.oy - 60, { capacityW: 4_000, sunPercent: 60 });
      g.node('pw-h3-ups', 'ups', 'Home battery', x + 220, h.oy + 440, { ratingW: 3_000, batteryWh: 5_000, chargePercent: 100 });
      g.line('pw-h3-solar', 'pw-h3-brk');
      g.line('pw-h3-brk', 'pw-h3-ups');
      g.line('pw-h3-ups', 'pw-h3-pdu');
    } else {
      g.line(`pw-${h.key}-brk`, `pw-${h.key}-pdu`);
    }
    g.feed(h.nodes.filter(NEEDS_MAINS), [`pw-${h.key}-pdu`]);
  }
}

export function buildStartNetwork(): NetworkTopology {
  resetMacs();
  const now = Date.now();
  const nodes: NetworkNode[] = [];
  const edges: NetworkEdge[] = [];
  const merge = (s: Sketch) => {
    nodes.push(...s.nodes);
    edges.push(...s.edges);
  };

  // Providers sit in the top middle, above the power line, so every building has a short run to its own.
  const providers = new Sketch(4000, -1500);
  buildProviders(providers);
  merge(providers);

  const company = new Sketch(0, 0);
  buildCompany(company);
  merge(company);

  const specs: Array<{ key: string; oy: number; spec: HomeSpec; build: (s: Sketch, h: HomeSpec) => void; isp: string; ispIface: string }> = [
    { key: 'h1', oy: 0, isp: 'isp-magenta', ispIface: '192.0.2.0/30', build: buildHomePlain, spec: { key: 'h1', label: 'Home 1', wan: { ip: '192.0.2.2', gw: '192.0.2.1', upstream: 'Magenta', link: '192.0.2.0/30' }, lan: '10.0.1' } },
    { key: 'h2', oy: 1000, isp: 'isp-a1', ispIface: '203.0.113.8/30', build: buildHomeMesh, spec: { key: 'h2', label: 'Home 2', wan: { ip: '203.0.113.10', gw: '203.0.113.9', upstream: 'A1', link: '203.0.113.8/30' }, lan: '10.0.2' } },
    { key: 'h3', oy: 2150, isp: 'isp-magenta', ispIface: '192.0.2.4/30', build: buildHomeOffice, spec: { key: 'h3', label: 'Home 3', wan: { ip: '192.0.2.6', gw: '192.0.2.5', upstream: 'Magenta', link: '192.0.2.4/30' }, lan: '10.0.3' } },
  ];
  const homes: Array<{ key: string; ox: number; oy: number; nodes: NetworkNode[] }> = [];
  for (const h of specs) {
    const s = new Sketch(4700, h.oy);
    h.build(s, h.spec);
    merge(s);
    homes.push({ key: h.key, ox: 4700, oy: h.oy, nodes: s.nodes });
    edges.push({
      id: `e-${h.isp}-${h.key}`,
      source: h.isp,
      target: `${h.key}-router`,
      label: h.ispIface,
      config: { bandwidth: '500 Mbps', latency: '4ms', duplex: 'full', status: 'up' },
    });
  }
  edges.push(
    { id: 'e-isp-magenta-company', source: 'isp-magenta', target: 'co-router', label: '203.0.113.0/30', config: { bandwidth: '1 Gbps', latency: '3ms', duplex: 'full', status: 'up' } },
    { id: 'e-isp-a1-company', source: 'isp-a1', target: 'co-router', label: '203.0.113.4/30', config: { bandwidth: '300 Mbps', latency: '5ms', duplex: 'full', status: 'up' } },
  );

  const grid = new Grid();
  buildPower(grid, providers.nodes, company.nodes, homes);
  nodes.push(...grid.nodes);
  edges.push(...grid.edges);

  return {
    id: 'example-start',
    name: 'The neighbourhood',
    description:
      'A company with a firewall, a load balancer and three subnets, three homes on two providers, and the power line that feeds them all.',
    nodes,
    edges,
    createdAt: now,
    updatedAt: now,
  };
}
