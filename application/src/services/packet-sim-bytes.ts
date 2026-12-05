import { GATEWAY, Host } from './packet-sim-hosts.js';
import { ipToOctets, isLocal, macToBytes, randInt } from './packet-sim-helpers.js';

// ── Checksums (real ones, computed over the actual bytes) ────────────────────
export function onesComplement16(bytes: number[]): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 2) {
    sum += ((bytes[i] << 8) | (bytes[i + 1] ?? 0)) >>> 0;
  }
  while (sum > 0xffff) sum = (sum & 0xffff) + (sum >>> 16);
  return ~sum & 0xffff;
}

// ── Byte builders ────────────────────────────────────────────────────────────
export function ethernetBytes(srcMac: string, dstMac: string, etherType: number): number[] {
  return [...macToBytes(dstMac), ...macToBytes(srcMac), (etherType >> 8) & 0xff, etherType & 0xff];
}

export function ipv4Header(
  srcIp: string,
  dstIp: string,
  proto: number,
  payloadLen: number,
  ttl: number,
  id: number,
): { bytes: number[]; checksum: number } {
  const totalLength = 20 + payloadLen;
  const header = [
    0x45,
    0x00,
    (totalLength >> 8) & 0xff,
    totalLength & 0xff,
    (id >> 8) & 0xff,
    id & 0xff,
    0x40,
    0x00, // DF set, no fragment
    ttl & 0xff,
    proto,
    0x00,
    0x00, // checksum placeholder
    ...ipToOctets(srcIp),
    ...ipToOctets(dstIp),
  ];
  const checksum = onesComplement16(header);
  header[10] = (checksum >> 8) & 0xff;
  header[11] = checksum & 0xff;
  return { bytes: header, checksum };
}

export function pseudoHeader(
  srcIp: string,
  dstIp: string,
  proto: number,
  transportLen: number,
): number[] {
  return [
    ...ipToOctets(srcIp),
    ...ipToOctets(dstIp),
    0x00,
    proto,
    (transportLen >> 8) & 0xff,
    transportLen & 0xff,
  ];
}

export function tcpSegment(
  srcPort: number,
  dstPort: number,
  seq: number,
  ack: number,
  flagsByte: number,
  window: number,
  payload: number[],
  srcIp: string,
  dstIp: string,
): { bytes: number[]; checksum: number } {
  const header = [
    (srcPort >> 8) & 0xff,
    srcPort & 0xff,
    (dstPort >> 8) & 0xff,
    dstPort & 0xff,
    (seq >>> 24) & 0xff,
    (seq >>> 16) & 0xff,
    (seq >>> 8) & 0xff,
    seq & 0xff,
    (ack >>> 24) & 0xff,
    (ack >>> 16) & 0xff,
    (ack >>> 8) & 0xff,
    ack & 0xff,
    0x50,
    flagsByte, // data offset 5 (no options)
    (window >> 8) & 0xff,
    window & 0xff,
    0x00,
    0x00, // checksum placeholder
    0x00,
    0x00, // urgent pointer
  ];
  const segment = [...header, ...payload];
  const sumInput = [...pseudoHeader(srcIp, dstIp, 6, segment.length), ...segment];
  if (sumInput.length % 2 !== 0) sumInput.push(0);
  const checksum = onesComplement16(sumInput);
  segment[16] = (checksum >> 8) & 0xff;
  segment[17] = checksum & 0xff;
  return { bytes: segment, checksum };
}

export function udpDatagram(
  srcPort: number,
  dstPort: number,
  payload: number[],
  srcIp: string,
  dstIp: string,
): { bytes: number[]; checksum: number } {
  const length = 8 + payload.length;
  const header = [
    (srcPort >> 8) & 0xff,
    srcPort & 0xff,
    (dstPort >> 8) & 0xff,
    dstPort & 0xff,
    (length >> 8) & 0xff,
    length & 0xff,
    0x00,
    0x00, // checksum placeholder
  ];
  const datagram = [...header, ...payload];
  const sumInput = [...pseudoHeader(srcIp, dstIp, 17, datagram.length), ...datagram];
  if (sumInput.length % 2 !== 0) sumInput.push(0);
  let checksum = onesComplement16(sumInput);
  if (checksum === 0) checksum = 0xffff;
  datagram[6] = (checksum >> 8) & 0xff;
  datagram[7] = checksum & 0xff;
  return { bytes: datagram, checksum };
}

export function generateHexDump(bytes: number[]): string[] {
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const chunk = bytes.slice(i, i + 16);
    const offset = i.toString(16).padStart(4, '0');
    const hex = chunk
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(' ')
      .padEnd(47, ' ');
    const ascii = chunk.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${offset}  ${hex}  ${ascii}`);
  }
  return lines;
}

export function getProtocolColor(protocol: string): string {
  const colors: Record<string, string> = {
    HTTP: '#1b4332',
    HTTPS: '#0d3b2e',
    DNS: '#1a3a5c',
    mDNS: '#16304a',
    TCP: '#1a1a2e',
    UDP: '#3d3300',
    ICMP: '#4a1020',
    ARP: '#3d3200',
    TLS: '#2d1b4e',
    SSH: '#1a2e1a',
    SMTP: '#2e1a2e',
    DHCP: '#103d3a',
    STP: '#3a2a10',
    NTP: '#10303d',
    LLDP: '#2a103d',
    SNMP: '#3d1030',
    OSPF: '#103d1a',
    SSDP: '#2a2a3d',
    SIP: '#3d2010',
  };
  return colors[protocol] || '#1a1a1a';
}

// Next-hop L2 addressing: off-subnet traffic is delivered to the gateway MAC.
export function nextHopMacs(src: Host, dst: Host): { srcMac: string; dstMac: string } {
  if (isLocal(src.ip) && isLocal(dst.ip)) return { srcMac: src.mac, dstMac: dst.mac };
  // crossing the router: the on-LAN peer MAC is the gateway
  if (isLocal(src.ip)) return { srcMac: src.mac, dstMac: GATEWAY.mac };
  return { srcMac: GATEWAY.mac, dstMac: dst.mac };
}

export function ttlFor(src: Host): number {
  // Replies coming back in from the internet have a decremented TTL.
  return src.kind === 'internet' || src.kind === 'dns' ? randInt(48, 58) : 64;
}
