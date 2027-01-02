export interface EthernetLayer {
  srcMac: string
  dstMac: string
  etherType: string
  etherTypeName: string
}

export interface IpLayer {
  version: number
  headerLength: number
  dscp: number
  ecn: number
  totalLength: number
  identification: string
  flags: string
  fragmentOffset: number
  ttl: number
  protocol: number
  protocolName: string
  checksum: string
  srcIp: string
  dstIp: string
}

export interface TcpFlags {
  fin: boolean
  syn: boolean
  rst: boolean
  psh: boolean
  ack: boolean
  urg: boolean
}

export interface TcpLayer {
  srcPort: number
  dstPort: number
  sequenceNumber: number
  acknowledgmentNumber: number
  dataOffset: number
  flags: TcpFlags
  windowSize: number
  checksum: string
  urgentPointer: number
}

export interface UdpLayer {
  srcPort: number
  dstPort: number
  length: number
  checksum: string
}

export interface IcmpLayer {
  type: number
  typeName: string
  code: number
  checksum: string
  identifier?: number
  sequenceNumber?: number
  data?: string
}

export interface DnsQuery {
  name: string
  type: string
  class: string
}

export interface DnsAnswer {
  name: string
  type: string
  class: string
  ttl: number
  dataLength: number
  address?: string
  cname?: string
}

export interface DnsLayer {
  transactionId: string
  flags: string
  isResponse: boolean
  opcode: string
  questions: number
  answerRRs: number
  authorityRRs: number
  additionalRRs: number
  queries: DnsQuery[]
  answers: DnsAnswer[]
}

export interface HttpLayer {
  isRequest: boolean
  method?: string
  uri?: string
  version: string
  statusCode?: number
  statusMessage?: string
  headers: Record<string, string>
  contentLength?: number
}

export interface ArpLayer {
  hardwareType: number
  protocolType: string
  hardwareSize: number
  protocolSize: number
  opcode: number
  opcodeName: string
  senderMac: string
  senderIp: string
  targetMac: string
  targetIp: string
}

export interface TlsLayer {
  contentType: string
  version: string
  length: number
  handshakeType?: string
  cipherSuites?: string[]
  serverName?: string
}

// Generic, render-everywhere view for protocols without a bespoke typed layer
// (DHCP, STP, NTP, LLDP, SNMP, OSPF, SSDP, mDNS, SIP, …)
export interface ProtoField {
  key: string
  value: string
}

export interface ProtoView {
  name: string
  summary?: string
  fields: ProtoField[]
}

export interface Packet {
  id: number
  timestamp: number
  relativeTime: number
  length: number
  capturedLength: number
  protocol: string
  info: string
  color: string
  ethernet?: EthernetLayer
  ip?: IpLayer
  tcp?: TcpLayer
  udp?: UdpLayer
  icmp?: IcmpLayer
  dns?: DnsLayer
  http?: HttpLayer
  arp?: ArpLayer
  tls?: TlsLayer
  protoViews?: ProtoView[]
  hexDump: string[]
  rawBytes: number[]
}

export interface PacketStats {
  total: number
  byProtocol: Record<string, number>
  bytesTotal: number
  startTime: number
  duration: number
  packetsPerSecond: number
  bytesPerSecond: number
}

export interface NetworkInterface {
  name: string
  ipAddress?: string
  subnetMask?: string
  cidr?: string
  /** IPv6 address with prefix length; hosts without one form it from a router's prefix. */
  ipv6?: string
  ipv6Gateway?: string
  macAddress?: string
  status: 'up' | 'down'
  speed?: string
  duplex?: 'full' | 'half'
  description?: string
  vlan?: number // access VLAN of this port (untagged = 1)
  /** A virtual card inside the device (VM, bridge): its DHCP request returns the address the device already holds. */
  virtual?: boolean
}

export interface RoutingTableEntry {
  id: string
  destination: string
  mask: string
  gateway: string
  interface: string
  metric: number
  type: 'static' | 'dynamic' | 'connected' | 'default'
  protocol?: string
}

export interface FirewallRule {
  id: string
  priority: number
  action: 'allow' | 'deny' | 'drop' | 'reject'
  protocol: 'tcp' | 'udp' | 'icmp' | 'any'
  srcIp: string
  srcPort: string
  dstIp: string
  dstPort: string
  direction: 'in' | 'out' | 'both'
  description: string
  enabled: boolean
  hits?: number
}

export interface VlanConfig {
  id: number
  name: string
  ports: string[]
  tagged: boolean
}

export interface DhcpConfig {
  enabled: boolean
  poolStart: string
  poolEnd: string
  subnetMask: string
  gateway: string
  dnsServers: string // comma-separated list
  leaseHours: number
}

export type DnsRecordType = 'A' | 'AAAA' | 'CNAME' | 'MX' | 'NS' | 'TXT'

export interface DnsRecord {
  id: string
  hostname: string
  type: DnsRecordType
  value: string
  ttl: number
}

export interface DnsConfig {
  enabled: boolean
  forwarders: string // comma-separated upstream resolvers
  records: DnsRecord[]
}

export interface ServiceConfig {
  id: string
  name: string // HTTP, HTTPS, FTP, SSH, DNS, SMTP, RDP, Telnet …
  port: number
  protocol: 'tcp' | 'udp'
  enabled: boolean
  description?: string
  version?: string
}

export interface WebPage {
  title: string
  body: string
}

export interface NetworkNodeConfig {
  hostname?: string
  description?: string
  interfaces?: NetworkInterface[]
  routingTable?: RoutingTableEntry[]
  firewallRules?: FirewallRule[]
  vlans?: VlanConfig[]
  dhcp?: DhcpConfig
  /** Router / L3 switch / firewall: forwards DHCP broadcasts as unicast to a server elsewhere (ip helper-address). */
  dhcpRelay?: boolean
  dns?: DnsConfig
  services?: ServiceConfig[]
  webPage?: WebPage
  /** Takes its address from a DHCP server. */
  dhcpClient?: boolean
  /** DNS servers set by hand on a computer, comma-separated. */
  dnsServers?: string
  /** Wireless client: name of the Wi-Fi network it is set to join. */
  wifiNetwork?: string
  /** Runtime only, never saved: the power grid does not reach this device. */
  gridOff?: boolean
  /** Access point: how far its radio reaches, in canvas pixels. */
  wifiRadius?: number
  /** Wi-Fi generation of an access point, repeater or wireless client. */
  wifiStandard?: 'wifi4' | 'wifi5' | 'wifi6' | 'wifi6e' | 'wifi7'
  /** Radios on the device: 1 solo, 2 dual, 3 tri, 4 quad band. */
  wifiBands?: 1 | 2 | 3 | 4
  power?: PowerConfig
  powered?: boolean // device power state (undefined = on)
  zone?: string // security zone (Internal/DMZ/External/Management/…)
  osType?: string
  model?: string
  serialNumber?: string
  mgmtIp?: string
  enabled?: boolean
}

/** Voltage level of a power line: transmission (hv), distribution (mv) or mains (lv, what devices take). */
export type PowerVoltage = 'hv' | 'mv' | 'lv'

/** Electrical settings of a power-grid node or of a device's own draw. All values are optional the power model has defaults. */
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
  | 'ups'

export interface NetworkNode {
  id: string
  type: NodeType
  label: string
  position: { x: number; y: number }
  config: NetworkNodeConfig
}

export interface NetworkEdge {
  id: string
  source: string
  target: string
  sourceHandle?: string
  targetHandle?: string
  label?: string
  config: {
    bandwidth?: string
    latency?: string
    duplex?: 'full' | 'half'
    vlan?: number[]
    encapsulation?: string
    status?: 'up' | 'down'
    /** 'power' for a power line, anything else is a data cable. */
    medium?: 'data' | 'power' | 'wireless'
    /** Power line: length in metres, which sets its loss. */
    lengthM?: number
    /** Data cable: copper twisted pair or optical fibre; the category or mode sets the default speed. */
    cable?: 'cat5e' | 'cat6' | 'cat6a' | 'cat7' | 'cat8' | 'fiber-multi' | 'fiber-single'
  }
}

export interface NetworkTopology {
  /** 'realistic' switches the power grid on. */
  difficulty?: 'standard' | 'realistic'
  id: string
  name: string
  description?: string
  nodes: NetworkNode[]
  edges: NetworkEdge[]
  createdAt: number
  updatedAt: number
}

export interface CIDRResult {
  input: string
  ipAddress: string
  cidrPrefix: number
  networkAddress: string
  broadcastAddress: string
  firstHost: string
  lastHost: string
  subnetMask: string
  wildcardMask: string
  totalHosts: number
  usableHosts: number
  binarySubnetMask: string
  binaryNetworkAddress: string
  binaryIpAddress: string
  ipClass: string
  isPrivate: boolean
  octets: number[]
  networkOctets: number[]
  broadcastOctets: number[]
}
