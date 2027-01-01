// Network-topology domain types (nodes, edges, device config).

export interface NetworkInterface {
  name: string;
  ipAddress?: string;
  subnetMask?: string;
  cidr?: string;
  /** IPv6 address with prefix length, e.g. 2001:db8:1::10/64. Hosts without one form it from a router's prefix. */
  ipv6?: string;
  /** Manual IPv6 default gateway; with SLAAC the router's link-local address is used instead. */
  ipv6Gateway?: string;
  macAddress?: string;
  status: 'up' | 'down';
  speed?: string;
  duplex?: 'full' | 'half';
  description?: string;
  vlan?: number; // access VLAN of this port (untagged = 1)
  virtual?: boolean; // virtual card inside the device: shares the primary interface's address
}

export interface RoutingTableEntry {
  id: string;
  destination: string;
  mask: string;
  gateway: string;
  interface: string;
  metric: number;
  type: 'static' | 'dynamic' | 'connected' | 'default';
  protocol?: string;
}

export interface FirewallRule {
  id: string;
  priority: number;
  action: 'allow' | 'deny' | 'drop' | 'reject';
  protocol: 'tcp' | 'udp' | 'icmp' | 'any';
  srcIp: string;
  srcPort: string;
  dstIp: string;
  dstPort: string;
  direction: 'in' | 'out' | 'both';
  description: string;
  enabled: boolean;
  hits?: number;
}

export interface VlanConfig {
  id: number;
  name: string;
  ports: string[];
  tagged: boolean;
}

export interface DhcpConfig {
  enabled: boolean;
  poolStart: string;
  poolEnd: string;
  subnetMask: string;
  gateway: string;
  dnsServers: string;
  leaseHours: number;
}

export type DnsRecordType = 'A' | 'AAAA' | 'CNAME' | 'MX' | 'NS' | 'TXT';

export interface DnsRecord {
  id: string;
  hostname: string;
  type: DnsRecordType;
  value: string;
  ttl: number;
}

export interface DnsConfig {
  enabled: boolean;
  forwarders: string;
  records: DnsRecord[];
}

export interface ServiceConfig {
  id: string;
  name: string;
  port: number;
  protocol: 'tcp' | 'udp';
  enabled: boolean;
  description?: string;
  version?: string;
}

export interface WebPage {
  title: string;
  body: string;
}

export interface NetworkNodeConfig {
  hostname?: string;
  description?: string;
  interfaces?: NetworkInterface[];
  routingTable?: RoutingTableEntry[];
  firewallRules?: FirewallRule[];
  vlans?: VlanConfig[];
  dhcp?: DhcpConfig;
  /** Router, L3 switch or firewall: forwards DHCP broadcasts to a server in another segment. */
  dhcpRelay?: boolean;
  /** Takes its address from a DHCP server; the engine works the lease out from the server's settings. */
  dhcpClient?: boolean;
  /** DNS servers set by hand on a host, comma-separated. Empty means the ones DHCP handed out, if any. */
  dnsServers?: string;
  /** Runtime only, never saved: the DNS servers that came with the DHCP lease. */
  leasedDns?: string;
  /** Wireless client: name of the Wi-Fi network it is set to join. */
  wifiNetwork?: string;
  /** Forwards only by its own ports and routing table, next hop included (repair tickets). */
  staticRouting?: boolean;
  dns?: DnsConfig;
  services?: ServiceConfig[];
  webPage?: WebPage;
  /** Runtime only, never saved: the power grid does not reach this device. */
  gridOff?: boolean
  /** Access point: how far its radio reaches, in canvas pixels. */
  wifiRadius?: number
  /** Wi-Fi generation of an access point, repeater or wireless client. */
  wifiStandard?: 'wifi4' | 'wifi5' | 'wifi6' | 'wifi6e' | 'wifi7'
  /** Radios on the device: 1 solo, 2 dual, 3 tri, 4 quad band. */
  wifiBands?: 1 | 2 | 3 | 4
  power?: PowerConfig;
  powered?: boolean;
  zone?: string; // security zone (Internal/DMZ/External/Management/…)
  osType?: string;
  model?: string;
  serialNumber?: string;
  mgmtIp?: string;
  enabled?: boolean;
}


/** Voltage level of a power line: transmission (hv), distribution (mv) or mains (lv, what devices take). */
export type PowerVoltage = 'hv' | 'mv' | 'lv'

/** Electrical settings of a power-grid node or of a device's own draw. All values are optional; the power model has defaults. */
export interface PowerConfig {
  /** Source: peak output in watts. Solar scales it with sunPercent. */
  capacityW?: number
  /** Solar: share of the peak output the sun gives right now (0 to 100). */
  sunPercent?: number
  /** Breaker, PDU, UPS inverter: the load in watts at which it trips or overloads. */
  ratingW?: number
  /** UPS: battery size and charge. */
  batteryWh?: number
  chargePercent?: number
  /** Transformer: voltage it takes in and gives out. */
  from?: PowerVoltage
  to?: PowerVoltage
  /** Device: own draw in watts, replacing the default for its type. */
  wattsW?: number
}

export type NodeType =
  | 'router'
  | 'l3switch'
  | 'switch'
  | 'hub'
  | 'firewall'
  | 'ids_ips'
  | 'vpn_gateway'
  | 'wifiap'
  | 'wifi_repeater'
  | 'mesh_router'
  | 'mesh_satellite'
  | 'load_balancer'
  | 'proxy'
  | 'api_gateway'
  | 'server'
  | 'dns'
  | 'dhcp'
  | 'mailserver'
  | 'fileserver'
  | 'database'
  | 'virtualhost'
  | 'nas'
  | 'storage'
  | 'pc'
  | 'laptop'
  | 'phone'
  | 'printer'
  | 'iot'
  | 'isp'
  | 'www'
  | 'cloud'
  | 'power_grid'
  | 'generator'
  | 'solar'
  | 'transformer'
  | 'breaker'
  | 'pdu'
  | 'ups';

export interface NetworkNode {
  id: string;
  type: NodeType;
  label: string;
  position: { x: number; y: number };
  config: NetworkNodeConfig;
}

export interface NetworkEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  label?: string;
  config: {
    bandwidth?: string;
    latency?: string;
    duplex?: 'full' | 'half';
    vlan?: number[];
    encapsulation?: string;
    status?: 'up' | 'down';
    /** 'power' for a power line, anything else is a data cable. */
    medium?: 'data' | 'power' | 'wireless';
    /** Power line: length in metres, which sets its loss. */
    lengthM?: number;
    /** Data cable: copper twisted pair or optical fibre; the category or mode sets the default speed. */
    cable?: 'cat5e' | 'cat6' | 'cat6a' | 'cat7' | 'cat8' | 'fiber-multi' | 'fiber-single';
  };
}

export interface NetworkTopology {
  /** 'realistic' switches the power grid on. */
  difficulty?: 'standard' | 'realistic';
  id: string;
  name: string;
  description?: string;
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  createdAt: number;
  updatedAt: number;
}
