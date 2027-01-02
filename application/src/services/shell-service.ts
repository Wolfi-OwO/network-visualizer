// The command line of a device: ping, tracert, ipconfig, arp -a and the IPv6 neighbor list. It answers
// from the same trace engine as the packet sender, and says in steps what to print and which packet to
// animate, so the canvas and the terminal stay in step.

import type { NetworkNode, NetworkTopology } from '../types/index.js';
import { formatIpv6, parseIpv6 } from '../lib/ipv6.js';
import { tracePacket, type TraceResult } from './packet-sender-service.js';
import {
  addressesOf, defaultRoute, inSubnet, ipToInt, ipv6Of, isDataLink, isInternet, isL3, nameOf,
  prefixOf, segmentOf, dnsLookup, withLeases, type Family,
} from './host-net.js';
import { resolveName } from './laptop-service.js';
import { arpFrame, icmp6Echo, icmpEcho, icmpError, neighborAdvertisement, neighborSolicitation } from './shell-frames.js';

export interface Neighbor {
  family: Family;
  ip: string;
  mac: string;
}
export interface Flight {
  kind: 'arp' | 'echo' | 'reply' | 'error';
  path: string[];
  edgePath: string[];
  ok: boolean;
  label: string;
}
export interface ShellStep {
  lines: string[];
  flight?: Flight;
}
export interface ShellResult {
  steps: ShellStep[];
  /** Plain-language reason for a failure; the terminal keeps it behind "Why?". */
  why?: string;
  learned: (Neighbor & { nodeId: string })[];
  frames: number[][];
}

const HELP = [
  'ping [-6] <address or name>      send echo requests',
  'tracert [-6] <address or name>   list the routers on the way',
  'ipconfig [/all]                  show this device\'s addresses',
  'nslookup <name>                  ask the DNS server for a name',
  'arp -a                           IPv4 addresses learned so far',
  'ndp -a                           IPv6 neighbors learned so far',
  'cls                              clear the window',
];

const macOf = (n: NetworkNode) =>
  n.config.interfaces?.find((i) => i.macAddress)?.macAddress ??
  // A device drawn without a MAC still needs one on the wire: a locally administered one from its id.
  ['02', '00', ...[0, 1, 2, 3].map((k) => (([...n.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) >>> (k * 8)) & 0xff).toString(16).padStart(2, '0'))].join(':');

const dashed = (mac: string) => mac.toLowerCase().replace(/:/g, '-');
const plain = (steps: string[]): ShellResult => ({ steps: [{ lines: steps }], learned: [], frames: [] });

interface Target {
  ip: string;
  node?: NetworkNode;
  label: string;
}

function resolve(topology: NetworkTopology, from: NetworkNode, word: string, family: Family, unpowered: string[] = []): Target | string {
  const literal = family === 6 || word.includes(':') ? parseIpv6(word) : /^(\d{1,3}\.){3}\d{1,3}$/.test(word) && word.split('.').every((o) => Number(o) <= 255) ? word : null;
  const near = new Set(segmentOf(topology, from.id).map((n) => n.id));
  // Separate LANs reuse the same private range, so a device on the own link wins.
  const nodes = [...topology.nodes].sort((a, b) => Number(near.has(b.id)) - Number(near.has(a.id)));
  if (literal) {
    const ip = Array.isArray(literal) ? formatIpv6(literal) : literal;
    const fam: Family = Array.isArray(literal) ? 6 : 4;
    return { ip, node: nodes.find((n) => addressesOf(topology, n, fam).includes(ip)), label: ip };
  }
  const lower = word.toLowerCase();
  let node = nodes.find((n) => n.config.hostname?.toLowerCase() === lower || n.label.toLowerCase() === lower);
  if (!node) {
    // A DNS server typed in by hand is the only one this computer asks, so a wrong one breaks names here too.
    const own = family === 4 && from.config.dnsServers?.trim() && lower.includes('.') ? resolveName(topology, from, lower, unpowered) : null;
    if (own && 'error' in own) return `Ping request could not find host ${word}. ${own.error}`;
    const answer = own ?? dnsLookup(topology, lower, family);
    if (answer) {
      node = nodes.find((n) => addressesOf(topology, n, family).includes(answer.ip));
      if (!node) return { ip: answer.ip, label: `${word} [${answer.ip}]` };
    }
  }
  const ip = node ? addressesOf(topology, node, family)[0] ?? (isInternet(node) && family === 4 ? '203.0.113.10' : undefined) : undefined;
  return ip ? { ip, node, label: `${word} [${ip}]` } : `Ping request could not find host ${word}. Please check the name and try again.`;
}

/** Path up to and including the hop where the trace stopped. */
export function flightOf(trace: TraceResult, kind: Flight['kind'], label: string): Flight {
  const last = trace.hops.at(-1)!.nodeId;
  const end = trace.path.indexOf(last);
  const path = end < 0 ? trace.path : trace.path.slice(0, end + 1);
  return { kind, path, edgePath: trace.edgePath.slice(0, path.length - 1), ok: trace.success, label };
}

export function reversed(f: Flight, kind: Flight['kind'], label: string): Flight {
  return { kind, label, ok: true, path: [...f.path].reverse(), edgePath: [...f.edgePath].reverse() };
}

/** Shortest cabled path, for the neighbor request: it only ever crosses the sender's own link. */
function linkPath(topology: NetworkTopology, from: string, to: string): { path: string[]; edgePath: string[] } | null {
  const allowed = new Set([from, ...segmentOf(topology, from).map((n) => n.id)]);
  if (!allowed.has(to)) return null;
  const queue = [{ path: [from], edgePath: [] as string[] }];
  const seen = new Set([from]);
  while (queue.length) {
    const here = queue.shift()!;
    const id = here.path.at(-1)!;
    if (id === to) return here;
    for (const e of topology.edges.filter(isDataLink)) {
      const next = e.source === id ? e.target : e.target === id ? e.source : null;
      if (!next || seen.has(next) || !allowed.has(next)) continue;
      seen.add(next);
      queue.push({ path: [...here.path, next], edgePath: [...here.edgePath, e.id] });
    }
  }
  return null;
}

interface NextHop {
  ip: string;
  node?: NetworkNode;
}

/** Who the sender must find on its own link: the target itself, or the default gateway. */
function nextHop(topology: NetworkTopology, src: NetworkNode, target: Target, family: Family): NextHop | null {
  const near = segmentOf(topology, src.id);
  const holds = (ip: string) => near.find((n) => n.config.powered !== false && addressesOf(topology, n, family).includes(ip));
  if (family === 6) {
    const mine = ipv6Of(topology, src);
    const direct = holds(target.ip);
    if (direct) return { ip: target.ip, node: direct };
    return mine.gateway ? { ip: mine.gateway, node: holds(mine.gateway) } : null;
  }
  const iface = src.config.interfaces?.[0];
  if (!iface?.ipAddress) return null;
  if (inSubnet(target.ip, iface.ipAddress, prefixOf(iface))) return { ip: target.ip, node: holds(target.ip) };
  const gateway = defaultRoute(src)?.gateway;
  if (gateway) return { ip: gateway, node: holds(gateway) };
  // A router picks its next hop from its table; the neighbor on the path is enough to show it.
  return isL3(src) && target.node ? { ip: target.ip, node: target.node } : null;
}

/** The interface address a router shows towards a neighbor in `towards`'s subnet. */
function facing(node: NetworkNode, towards: string, family: Family, topology: NetworkTopology): string {
  if (family === 6) return addressesOf(topology, node, 6)[0] ?? '*';
  const all = node.config.interfaces?.filter((i) => i.ipAddress) ?? [];
  return (all.find((i) => inSubnet(towards, i.ipAddress!, prefixOf(i))) ?? all[0])?.ipAddress ?? '*';
}

export interface Attempt {
  forward: TraceResult;
  back?: TraceResult;
  ok: boolean;
}

export function attempt(topology: NetworkTopology, src: NetworkNode, dst: NetworkNode, family: Family, unpowered: string[], ttl = 64): Attempt {
  const request = { protocol: 'icmp' as const, family, unpoweredNodeIds: unpowered, ttl };
  const forward = tracePacket(topology, { ...request, srcNodeId: src.id, dstNodeId: dst.id });
  if (!forward.success) return { forward, ok: false };
  return { forward, ...returnPath(topology, src, dst, family, unpowered, forward, ttl) };
}

/** Whether the answer to a delivered packet gets home, for ping as for a TCP connection. */
export function returnPath(
  topology: NetworkTopology,
  src: NetworkNode,
  dst: NetworkNode,
  family: Family,
  unpowered: string[],
  forward: Attempt['forward'],
  ttl = 64,
): { back?: Attempt['back']; ok: boolean } {
  const request = { protocol: 'icmp' as const, family, unpoweredNodeIds: unpowered, ttl };
  // Behind source NAT the reply is addressed to the router and follows its table back.
  const translated = family === 4 && forward.packet.srcIp !== src.config.interfaces?.[0]?.ipAddress && !isInternet(src);
  if (translated) return { ok: true };
  const back = tracePacket(topology, { ...request, srcNodeId: dst.id, dstNodeId: src.id, reply: false, ttl: 64 });
  // The reply is stateful through firewalls; what can still stop it is addressing and routing.
  const stateful = back.success ? back : tracePacket(topology, { ...request, srcNodeId: dst.id, dstNodeId: src.id, reply: true });
  const hostFault = !back.success && /mask|gateway|Duplicate|IPv6|prefix/i.test(back.blockedBy ?? '');
  return { back: hostFault ? back : stateful, ok: !hostFault && stateful.success };
}

function ping(topology: NetworkTopology, src: NetworkNode, target: Target, family: Family, unpowered: string[], cache: Neighbor[]): ShellResult {
  const result: ShellResult = { steps: [{ lines: ['', `Pinging ${target.label} with 32 bytes of data:`] }], learned: [], frames: [] };
  const mine = addressesOf(topology, src, family)[0];
  if (!mine) {
    result.steps.push({ lines: ['PING: transmit failed. General failure.'] });
    result.why = family === 6 ? `${nameOf(src)} has no IPv6 address. Give a router on this link an IPv6 prefix, or type an address in.` : `${nameOf(src)} has no IP address. Give it one or let DHCP hand one out.`;
    return result;
  }
  const off = new Set(unpowered);
  const live = off.size ? { ...topology, nodes: topology.nodes.map((n) => (off.has(n.id) ? { ...n, config: { ...n.config, powered: false } } : n)) } : topology;
  if (src.config.powered === false || off.has(src.id)) return plain([`${nameOf(src)} is switched off.`]);

  const srcMac = macOf(src);
  const hop = nextHop(live, src, target, family);
  let gatewayMac = hop?.node ? macOf(hop.node) : undefined;
  const cached = hop && cache.find((n) => n.ip === hop.ip);
  if (hop && !cached) {
    const route = hop.node ? linkPath(live, src.id, hop.node.id) : null;
    const request = family === 4 ? arpFrame(1, srcMac, mine, '00:00:00:00:00:00', hop.ip) : neighborSolicitation(srcMac, mine, hop.ip);
    result.frames.push(request);
    const what = family === 4 ? `ARP: who has ${hop.ip}?` : `Neighbor solicitation for ${hop.ip}`;
    if (route && hop.node) {
      const out: Flight = { kind: 'arp', ...route, ok: true, label: what };
      result.steps.push({ lines: [], flight: out }, { lines: [], flight: reversed(out, 'arp', `${hop.ip} is at ${dashed(gatewayMac!)}`) });
      result.frames.push(family === 4 ? arpFrame(2, gatewayMac!, hop.ip, srcMac, mine) : neighborAdvertisement(gatewayMac!, srcMac, hop.ip, mine));
      result.learned.push({ nodeId: src.id, family, ip: hop.ip, mac: gatewayMac! }, { nodeId: hop.node.id, family, ip: mine, mac: srcMac });
    } else {
      gatewayMac = undefined;
      // Nobody answers: the request floods the link and dies there.
      const far = segmentOf(live, src.id).at(-1);
      const reach = far && linkPath(live, src.id, far.id);
      if (reach) result.steps.push({ lines: [], flight: { kind: 'arp', ...reach, ok: false, label: what } });
    }
  }

  const dst = target.node;
  const tried = dst ? attempt(live, src, dst, family, unpowered) : undefined;
  const answered = !!tried?.ok;
  const dstIp = target.ip;
  const latency = Math.max(1, Math.round((tried?.forward.totalLatencyMs ?? 0) * 2));
  const hops = tried?.back?.hops.filter((h) => ['router', 'l3switch', 'firewall', 'isp'].includes(h.nodeType) && h.nodeId !== dst?.id).length ?? 0;

  let failure = 'Request timed out.';
  let errorFlight: Flight | undefined;
  if (!answered) {
    const blocker = tried?.forward.hops.at(-1);
    const blockerNode = blocker && live.nodes.find((n) => n.id === blocker.nodeId);
    const deliveredThere = tried?.forward.success;
    result.why = deliveredThere
      ? `The request arrives, but the reply cannot get back: ${tried.back!.hops.at(-1)!.detail}`
      : blocker?.detail ?? (hop && !hop.node ? `Nobody on this link answers for ${hop.ip}.` : `No device has the address ${dstIp}.`);
    const hostFault = /mask|gateway|IPv6 address|prefix/i.test(tried?.forward.blockedBy ?? '');
    if (!hop) failure = 'PING: transmit failed. General failure.';
    else if (!hop.node || (hostFault && !deliveredThere)) failure = `Reply from ${mine}: Destination host unreachable.`;
    else if (blockerNode && isL3(blockerNode) && blocker?.action !== 'firewall_drop' && !deliveredThere) {
      const routerIp = facing(blockerNode, mine, family, live);
      failure = `Reply from ${routerIp}: Destination net unreachable.`;
      errorFlight = reversed(flightOf(tried!.forward, 'echo', ''), 'error', 'Destination unreachable');
    }
  }

  const id = 1;
  for (let seq = 1; seq <= 4; seq++) {
    const dmac = gatewayMac ?? 'ff:ff:ff:ff:ff:ff';
    const frame = family === 4 ? icmpEcho(false, srcMac, dmac, mine, dstIp, 128, id, seq) : icmp6Echo(false, srcMac, dmac, mine, dstIp, 64, id, seq);
    if (gatewayMac) result.frames.push(frame);
    const reply = answered
      ? `Reply from ${dstIp}: ${family === 4 ? 'bytes=32 ' : ''}time=${latency}ms${family === 4 ? ` TTL=${64 - hops}` : ''}`
      : failure;
    const flight = tried && gatewayMac && tried.forward.path.length > 1 ? flightOf(tried.forward, 'echo', 'Echo request') : undefined;
    if (answered) {
      result.frames.push(family === 4 ? icmpEcho(true, gatewayMac!, srcMac, dstIp, mine, 64 - hops, id, seq) : icmp6Echo(true, gatewayMac!, srcMac, dstIp, mine, 64 - hops, id, seq));
    } else if (errorFlight && gatewayMac && family === 4) {
      result.frames.push(icmpError(3, 0, frame, gatewayMac, srcMac, failure.split(' ')[2].replace(':', ''), mine));
    }
    // Only the first exchange is animated: the other three take the same way.
    if (seq === 1 && flight) {
      result.steps.push({ lines: [], flight });
      const returning = answered ? (tried!.back ? flightOf(tried!.back, 'reply', 'Echo reply') : reversed(flight, 'reply', 'Echo reply')) : errorFlight;
      result.steps.push({ lines: [reply], flight: returning });
    } else {
      result.steps.push({ lines: [reply] });
    }
  }

  const got = answered || failure.startsWith('Reply from') ? 4 : 0;
  result.steps.push({
    lines: [
      '',
      `Ping statistics for ${dstIp}:`,
      `    Packets: Sent = 4, Received = ${got}, Lost = ${4 - got} (${(4 - got) * 25}% loss),`,
      ...(answered ? ['Approximate round trip times in milli-seconds:', `    Minimum = ${latency}ms, Maximum = ${latency}ms, Average = ${latency}ms`] : []),
    ],
  });
  return result;
}

function tracert(topology: NetworkTopology, src: NetworkNode, target: Target, family: Family, unpowered: string[]): ShellResult {
  const lines = ['', `Tracing route to ${target.label} over a maximum of 30 hops`, ''];
  const result: ShellResult = { steps: [{ lines }], learned: [], frames: [] };
  const mine = addressesOf(topology, src, family)[0];
  if (!mine || !target.node) {
    result.steps.push({ lines: ['  1     *        *        *     Request timed out.', '', 'Trace complete.'] });
    result.why = mine ? `No device has the address ${target.ip}.` : `${nameOf(src)} has no address.`;
    return result;
  }
  const tried = attempt(topology, src, target.node, family, unpowered);
  const trace = tried.forward;
  let time = 0;
  let n = 0;
  let previous = mine;
  const row = (ms: number, what: string) => `${String(++n).padStart(3)}  ${[0, 1, 2].map(() => `${String(ms).padStart(4)} ms`).join('  ')}  ${what}`;
  for (const [i, hop] of trace.hops.entries()) {
    time += hop.latencyMs * 2;
    if (i === 0) continue;
    const node = topology.nodes.find((x) => x.id === hop.nodeId);
    const arrived = hop.action === 'delivered';
    const router = node && (isL3(node) || node.type === 'isp');
    const stopped = !arrived && i === trace.hops.length - 1 && !trace.success;
    if (!router && !arrived && !stopped) continue;
    const flight: Flight = { kind: 'echo', path: trace.path.slice(0, i + 1), edgePath: trace.edgePath.slice(0, i), ok: !stopped, label: `TTL=${n + 1}` };
    if (stopped) {
      result.steps.push({ lines: [`${String(++n).padStart(3)}     *        *        *     Request timed out.`], flight });
      break;
    }
    const ip = arrived ? target.ip : facing(node!, previous, family, topology);
    previous = ip;
    result.steps.push({ lines: [row(Math.max(1, Math.round(time)), ip)], flight });
  }
  if (!tried.ok) result.why = trace.success ? `The route there works, but the reply cannot get back: ${tried.back!.hops.at(-1)!.detail}` : trace.hops.at(-1)!.detail;
  result.steps.push({ lines: ['', 'Trace complete.'] });
  return result;
}

function ipconfig(topology: NetworkTopology, node: NetworkNode, all: boolean): ShellResult {
  const row = (label: string, value: string) => `   ${`${label} `.padEnd(28, '. ').slice(0, 27)} : ${value}`;
  const lines = ['', 'Windows IP Configuration', ''];
  if (all) lines.push(row('Host Name', nameOf(node)), '');
  for (const [index, iface] of (node.config.interfaces ?? []).entries()) {
    const six = index === 0 ? ipv6Of(topology, node) : undefined;
    lines.push(`Ethernet adapter ${iface.name}:`, '');
    if (all) lines.push(row('Physical Address', dashed(iface.macAddress ?? macOf(node))));
    if (iface.status === 'down') {
      lines.push(row('Media State', 'Media disconnected'), '');
      continue;
    }
    if (six?.address) lines.push(row('IPv6 Address', `${six.address}${six.auto ? '  (from router advertisement)' : ''}`));
    else if (iface.ipv6) lines.push(row('IPv6 Address', iface.ipv6));
    if (six?.linkLocal) lines.push(row('Link-local IPv6 Address', six.linkLocal));
    lines.push(row('IPv4 Address', iface.ipAddress ?? ''));
    lines.push(row('Subnet Mask', iface.ipAddress ? iface.subnetMask ?? maskText(prefixOf(iface)) : ''));
    const gateways = [index === 0 ? six?.gateway : undefined, index === 0 ? defaultRoute(node)?.gateway : undefined].filter(Boolean) as string[];
    lines.push(row('Default Gateway', gateways[0] ?? ''), ...gateways.slice(1).map((g) => `${' '.repeat(33)}${g}`), '');
  }
  return plain(lines);
}

function maskText(prefix: number): string {
  const n = prefix <= 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return [24, 16, 8, 0].map((s) => (n >>> s) & 0xff).join('.');
}

function neighborTable(topology: NetworkTopology, node: NetworkNode, family: Family, cache: Neighbor[]): ShellResult {
  const own = family === 4 ? addressesOf(topology, node, 4)[0] : ipv6Of(topology, node).linkLocal;
  const rows = cache.filter((n) => n.family === family);
  if (!rows.length) return plain([family === 4 ? 'No ARP Entries Found.' : 'No IPv6 neighbors learned yet.', 'Entries appear after this device has sent something.']);
  const width = family === 4 ? 22 : 42;
  const sorted = [...rows].sort((a, b) => (family === 4 ? ipToInt(a.ip) - ipToInt(b.ip) : a.ip.localeCompare(b.ip)));
  return plain(['', `Interface: ${own ?? '-'}`, `  ${'Internet Address'.padEnd(width)}${'Physical Address'.padEnd(22)}Type`, ...sorted.map((n) => `  ${n.ip.padEnd(width)}${dashed(n.mac).padEnd(22)}dynamic`)]);
}

export function runCommand(
  topology: NetworkTopology,
  nodeId: string,
  line: string,
  { unpowered = [], cache = [] }: { unpowered?: string[]; cache?: Neighbor[] } = {},
): ShellResult {
  topology = withLeases(topology);
  const node = topology.nodes.find((n) => n.id === nodeId);
  if (!node) return plain(['This device is not in the network.']);
  const [command = '', ...args] = line.trim().split(/\s+/);
  const name = command.toLowerCase();
  const flags = args.filter((a) => a.startsWith('-') || a.startsWith('/')).map((a) => a.toLowerCase());
  const word = args.find((a) => !a.startsWith('-') && !a.startsWith('/'));
  switch (name) {
    case '':
      return plain([]);
    case 'help':
    case '?':
      return plain(HELP);
    case 'ipconfig':
    case 'ifconfig':
      return ipconfig(topology, node, flags.includes('/all') || flags.includes('-a'));
    case 'arp':
      return neighborTable(topology, node, 4, cache);
    case 'ndp':
      return neighborTable(topology, node, 6, cache);
    case 'nslookup': {
      if (!word) return plain(['Usage: nslookup <name>']);
      const answer = resolveName(topology, node, word, unpowered);
      if ('error' in answer) return plain([...(answer.asked ? [`Server:  ${answer.asked}`, ''] : []), `*** ${answer.error}`]);
      return plain([...(answer.server ? [`Server:  ${answer.server.name}`, `Address: ${answer.server.ip}`, ''] : []), `Name:    ${word}`, `Address: ${answer.ip}`]);
    }
    case 'netsh':
      return /ipv6 show neighbors/i.test(line) ? neighborTable(topology, node, 6, cache) : plain(['Only "netsh interface ipv6 show neighbors" is supported.']);
    case 'ping':
    case 'ping6':
    case 'tracert':
    case 'traceroute': {
      // An unsupported switch would otherwise be skipped and its value taken for the host name.
      const unknown = flags.find((f) => f !== '-6' && f !== '-4');
      if (unknown) return plain([`${unknown} is not supported here. Usage: ${name} [-6] <address or name>`]);
      if (!word) return plain([`Usage: ${name} [-6] <address or name>`]);
      const family: Family = name === 'ping6' || flags.includes('-6') || word.includes(':') ? 6 : 4;
      const target = resolve(topology, node, word, family, unpowered);
      if (typeof target === 'string') return plain([target]);
      return name.startsWith('ping') ? ping(topology, node, target, family, unpowered, cache) : tracert(topology, node, target, family, unpowered);
    }
    default:
      return plain([`'${command}' is not recognized as a command. Type help for the list.`]);
  }
}
