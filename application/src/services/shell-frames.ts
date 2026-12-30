// Real Ethernet frames for what the device command line sends, so a session can be opened in Wireshark.

import { macToBytes6, multicastMac, parseIpv6, solicitedNode } from '../lib/ipv6.js';
import { ethernetBytes, ipv4Header, onesComplement16 } from './packet-sim-bytes.js';

const BROADCAST = 'ff:ff:ff:ff:ff:ff';
const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const v4 = (ip: string) => ip.split('.').map(Number);
const PING_DATA = Array.from({ length: 32 }, (_, i) => 0x61 + (i % 23));

export function arpFrame(op: 1 | 2, senderMac: string, senderIp: string, targetMac: string, targetIp: string): number[] {
  return [
    ...ethernetBytes(senderMac, op === 1 ? BROADCAST : targetMac, 0x0806),
    ...u16(1), ...u16(0x0800), 6, 4, ...u16(op),
    ...macToBytes6(senderMac), ...v4(senderIp),
    ...(op === 1 ? [0, 0, 0, 0, 0, 0] : macToBytes6(targetMac)), ...v4(targetIp),
  ];
}

function icmpMessage(type: number, code: number, rest: number[], body: number[]): number[] {
  const message = [type, code, 0, 0, ...rest, ...body];
  const sum = onesComplement16(message);
  message[2] = sum >> 8;
  message[3] = sum & 0xff;
  return message;
}

export function icmpEcho(reply: boolean, srcMac: string, dstMac: string, srcIp: string, dstIp: string, ttl: number, id: number, seq: number): number[] {
  const icmp = icmpMessage(reply ? 0 : 8, 0, [...u16(id), ...u16(seq)], PING_DATA);
  return [...ethernetBytes(srcMac, dstMac, 0x0800), ...ipv4Header(srcIp, dstIp, 1, icmp.length, ttl, seq).bytes, ...icmp];
}

/** ICMP error from a router: it quotes the IP header and first 8 bytes of the packet it gave up on. */
export function icmpError(type: 3 | 11, code: number, original: number[], srcMac: string, dstMac: string, srcIp: string, dstIp: string): number[] {
  const icmp = icmpMessage(type, code, [0, 0, 0, 0], original.slice(14, 14 + 28));
  return [...ethernetBytes(srcMac, dstMac, 0x0800), ...ipv4Header(srcIp, dstIp, 1, icmp.length, 64, 1).bytes, ...icmp];
}

function ipv6Frame(srcMac: string, dstMac: string, srcIp: number[], dstIp: number[], hopLimit: number, type: number, rest: number[]): number[] {
  const message = [type, 0, 0, 0, ...rest];
  const pseudo = [...srcIp, ...dstIp, 0, 0, ...u16(message.length), 0, 0, 0, 58];
  const sum = onesComplement16([...pseudo, ...message]);
  message[2] = sum >> 8;
  message[3] = sum & 0xff;
  return [...ethernetBytes(srcMac, dstMac, 0x86dd), 0x60, 0, 0, 0, ...u16(message.length), 58, hopLimit, ...srcIp, ...dstIp, ...message];
}

const addr = (ip: string) => parseIpv6(ip) ?? new Array<number>(16).fill(0);

export function neighborSolicitation(srcMac: string, srcIp: string, targetIp: string): number[] {
  const group = solicitedNode(addr(targetIp));
  return ipv6Frame(srcMac, multicastMac(group), addr(srcIp), group, 255, 135, [0, 0, 0, 0, ...addr(targetIp), 1, 1, ...macToBytes6(srcMac)]);
}

export function neighborAdvertisement(srcMac: string, dstMac: string, targetIp: string, dstIp: string): number[] {
  return ipv6Frame(srcMac, dstMac, addr(targetIp), addr(dstIp), 255, 136, [0x60, 0, 0, 0, ...addr(targetIp), 2, 1, ...macToBytes6(srcMac)]);
}

export function icmp6Echo(reply: boolean, srcMac: string, dstMac: string, srcIp: string, dstIp: string, hopLimit: number, id: number, seq: number): number[] {
  return ipv6Frame(srcMac, dstMac, addr(srcIp), addr(dstIp), hopLimit, reply ? 129 : 128, [...u16(id), ...u16(seq), ...PING_DATA]);
}
