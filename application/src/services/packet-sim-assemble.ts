import { Packet, EthernetLayer, IpLayer, TcpLayer, UdpLayer, ProtoView } from '../types/index.js';
import { Host } from './packet-sim-hosts.js';
import { hex16, randInt } from './packet-sim-helpers.js';
import {
  ethernetBytes,
  generateHexDump,
  getProtocolColor,
  ipv4Header,
  nextHopMacs,
  tcpSegment,
  ttlFor,
  udpDatagram,
} from './packet-sim-bytes.js';
import { schedule } from './packet-sim-schedule.js';

export function baseIpLayer(
  srcIp: string,
  dstIp: string,
  proto: number,
  protoName: string,
  payloadLen: number,
  ttl: number,
  id: number,
  checksum: number,
): IpLayer {
  return {
    version: 4,
    headerLength: 20,
    dscp: 0,
    ecn: 0,
    totalLength: 20 + payloadLen,
    identification: hex16(id),
    flags: '0x40',
    fragmentOffset: 0,
    ttl,
    protocol: proto,
    protocolName: protoName,
    checksum: hex16(checksum),
    srcIp,
    dstIp,
  };
}

export interface TcpOpts {
  at: number;
  src: Host;
  dst: Host;
  srcPort: number;
  dstPort: number;
  seq: number;
  ack: number;
  flags: {
    syn?: boolean;
    ack?: boolean;
    psh?: boolean;
    fin?: boolean;
    rst?: boolean;
    urg?: boolean;
  };
  window?: number;
  payload?: number[];
  protocol: string;
  info: string;
  http?: Packet['http'];
  tls?: Packet['tls'];
}

export function emitTcp(o: TcpOpts): void {
  const payload = o.payload ?? [];
  const window = o.window ?? 64240;
  const ipId = randInt(0, 0xffff);
  const ttl = ttlFor(o.src);
  const flagsByte =
    (o.flags.fin ? 0x01 : 0) |
    (o.flags.syn ? 0x02 : 0) |
    (o.flags.rst ? 0x04 : 0) |
    (o.flags.psh ? 0x08 : 0) |
    (o.flags.ack ? 0x10 : 0) |
    (o.flags.urg ? 0x20 : 0);

  const seg = tcpSegment(
    o.srcPort,
    o.dstPort,
    o.seq,
    o.ack,
    flagsByte,
    window,
    payload,
    o.src.ip,
    o.dst.ip,
  );
  const ipH = ipv4Header(o.src.ip, o.dst.ip, 6, seg.bytes.length, ttl, ipId);
  const { srcMac, dstMac } = nextHopMacs(o.src, o.dst);
  const rawBytes = [...ethernetBytes(srcMac, dstMac, 0x0800), ...ipH.bytes, ...seg.bytes];

  const ethernet: EthernetLayer = { srcMac, dstMac, etherType: '0x0800', etherTypeName: 'IPv4' };
  const tcp: TcpLayer = {
    srcPort: o.srcPort,
    dstPort: o.dstPort,
    sequenceNumber: o.seq,
    acknowledgmentNumber: o.ack,
    dataOffset: 5,
    flags: {
      fin: !!o.flags.fin,
      syn: !!o.flags.syn,
      rst: !!o.flags.rst,
      psh: !!o.flags.psh,
      ack: !!o.flags.ack,
      urg: !!o.flags.urg,
    },
    windowSize: window,
    checksum: hex16(seg.checksum),
    urgentPointer: 0,
  };

  schedule(o.at, {
    id: 0,
    timestamp: o.at,
    relativeTime: 0,
    length: rawBytes.length,
    capturedLength: rawBytes.length,
    protocol: o.protocol,
    info: o.info,
    color: getProtocolColor(o.protocol),
    ethernet,
    ip: baseIpLayer(o.src.ip, o.dst.ip, 6, 'TCP', seg.bytes.length, ttl, ipId, ipH.checksum),
    tcp,
    http: o.http,
    tls: o.tls,
    hexDump: generateHexDump(rawBytes),
    rawBytes,
  });
}

export interface UdpOpts {
  at: number;
  src: Host;
  dst: Host;
  srcPort: number;
  dstPort: number;
  payload: number[];
  protocol: string;
  info: string;
  dns?: Packet['dns'];
  protoViews?: ProtoView[];
  multicastMac?: string;
}

export function emitUdp(o: UdpOpts): void {
  const ipId = randInt(0, 0xffff);
  const ttl = ttlFor(o.src);
  const dg = udpDatagram(o.srcPort, o.dstPort, o.payload, o.src.ip, o.dst.ip);
  const ipH = ipv4Header(o.src.ip, o.dst.ip, 17, dg.bytes.length, ttl, ipId);
  const { srcMac, dstMac } = o.multicastMac
    ? { srcMac: o.src.mac, dstMac: o.multicastMac }
    : nextHopMacs(o.src, o.dst);
  const rawBytes = [...ethernetBytes(srcMac, dstMac, 0x0800), ...ipH.bytes, ...dg.bytes];

  const udp: UdpLayer = {
    srcPort: o.srcPort,
    dstPort: o.dstPort,
    length: 8 + o.payload.length,
    checksum: hex16(dg.checksum),
  };

  schedule(o.at, {
    id: 0,
    timestamp: o.at,
    relativeTime: 0,
    length: rawBytes.length,
    capturedLength: rawBytes.length,
    protocol: o.protocol,
    info: o.info,
    color: getProtocolColor(o.protocol),
    ethernet: { srcMac, dstMac, etherType: '0x0800', etherTypeName: 'IPv4' },
    ip: baseIpLayer(o.src.ip, o.dst.ip, 17, 'UDP', dg.bytes.length, ttl, ipId, ipH.checksum),
    udp,
    dns: o.dns,
    protoViews: o.protoViews,
    hexDump: generateHexDump(rawBytes),
    rawBytes,
  });
}

export function bytesOf(s: string): number[] {
  return Array.from(s).map((c) => c.charCodeAt(0));
}
export function randomPayload(len: number): number[] {
  return Array.from({ length: len }, () => randInt(0, 255));
}
