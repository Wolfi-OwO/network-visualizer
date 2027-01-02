// What a computer in the simulated network does when its user looks up a name or opens a web page. Nothing here
// has routing rules of its own: packets go through tracePacket, so the browser agrees with ping and the canvas.

import type { NetworkNode, NetworkTopology } from '../types/index.js';
import { formatIpv6, parseIpv6 } from '../lib/ipv6.js';
import { addressesOf, isInternet, segmentOf, withLeases, type Family, dnsLookup } from './host-net.js';
import { tracePacket } from './packet-sender-service.js';
import { flightOf, returnPath, reversed, type Flight } from './shell-service.js';

const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/;

export const dnsServersOf = (node: NetworkNode): string[] =>
  (node.config.dnsServers?.trim() || node.config.leasedDns || '')
    .split(/[,\s]+/)
    .filter(Boolean);

export interface Resolved {
  ip: string;
  node?: NetworkNode;
  /** The DNS server that answered; absent for an address typed as such or a local device name. */
  server?: { name: string; ip: string };
}

export interface ResolveFailure {
  error: string;
  /** The DNS server that was asked, when there was one. */
  asked?: string;
}

const nameOf = (n: NetworkNode) => n.config.hostname || n.label;

function reaches(topology: NetworkTopology, src: NetworkNode, dst: NetworkNode, unpowered: string[]): boolean {
  const request = { protocol: 'udp' as const, family: 4 as Family, unpoweredNodeIds: unpowered };
  const forward = tracePacket(topology, { ...request, srcNodeId: src.id, dstNodeId: dst.id, dstPort: 53 });
  return forward.success && returnPath(topology, src, dst, 4, unpowered, forward).ok;
}

/** The topology must already carry its DHCP leases. */
export function resolveName(topology: NetworkTopology, src: NetworkNode, name: string, unpowered: string[] = []): Resolved | ResolveFailure {
  const near = new Set(segmentOf(topology, src.id).map((n) => n.id));
  // Separate LANs reuse the same private range, so a device on the own link wins.
  const nodes = [...topology.nodes].sort((a, b) => Number(near.has(b.id)) - Number(near.has(a.id)));
  const byIp = (ip: string, family: Family) => nodes.find((n) => addressesOf(topology, n, family).includes(ip));
  const internet = () => nodes.find(isInternet);

  const v6 = name.includes(':') ? parseIpv6(name) : null;
  if (v6) {
    const ip = formatIpv6(v6);
    return { ip, node: byIp(ip, 6) };
  }
  if (IPV4.test(name)) {
    if (name.split('.').some((o) => Number(o) > 255)) return { error: `${name} is not an IP address.` };
    return { ip: name, node: byIp(name, 4) };
  }

  const lower = name.toLowerCase();
  const local = nodes.find((n) => nameOf(n).toLowerCase() === lower || n.label.toLowerCase() === lower);
  // A name without a dot is answered on the local link, as Windows does for computer names.
  if (!lower.includes('.') && local && near.has(local.id)) {
    const ip = addressesOf(topology, local, 4)[0];
    if (ip) return { ip, node: local };
  }

  const servers = dnsServersOf(src);
  if (!servers.length) {
    // Networks drawn before computers had a DNS setting of their own: any DNS server answers, as ping does.
    const hit = dnsLookup(topology, lower, 4);
    return hit ? { ip: hit.ip, node: byIp(hit.ip, 4) } : { error: 'No DNS server is set, so the name cannot be looked up.' };
  }
  let reached = false;
  for (const address of servers) {
    const server = byIp(address, 4);
    // An address outside the drawing is a public resolver: it answers only if the computer gets to the internet.
    const target = server ?? internet();
    if (!target || server?.config.powered === false || (server && !server.config.dns?.enabled && !isInternet(server))) continue;
    if (!reaches(topology, src, target, unpowered)) continue;
    reached = true;
    const records = server?.config.dns?.enabled
      ? [server]
      : topology.nodes.filter((n) => isInternet(n) && n.config.dns?.enabled);
    const record = records.flatMap((n) => n.config.dns?.records ?? []).find((r) => r.type === 'A' && r.hostname.toLowerCase() === lower);
    if (record) return { ip: record.value, node: byIp(record.value, 4), server: { name: server ? nameOf(server) : 'Public DNS', ip: address } };
  }
  return reached
    ? { error: `The DNS server has no record for ${name}.`, asked: servers.join(', ') }
    : { error: 'The DNS server did not answer.', asked: servers.join(', ') };
}

export type PageProblem = 'address' | 'dns' | 'network' | 'blocked' | 'refused';

export interface PageResult {
  url: string;
  ip?: string;
  page?: { title: string; body: string; server: string };
  problem?: { kind: PageProblem; detail: string };
  flights: Flight[];
}

export function loadPage(topology: NetworkTopology, nodeId: string, address: string, unpowered: string[] = []): PageResult {
  topology = withLeases(topology);
  const match = /^(?:(https?):\/\/)?([^/?#\s]+)/i.exec(address.trim());
  const scheme = match?.[1]?.toLowerCase() ?? 'http';
  const [, host = '', portText] = /^\[?([^\]]*?)\]?(?::(\d{1,5}))?$/.exec(match?.[2] ?? '') ?? [];
  const port = portText ? Number(portText) : scheme === 'https' ? 443 : 80;
  const url = `${scheme}://${match?.[2] ?? address.trim()}`;
  const fail = (kind: PageProblem, detail: string, extra: Partial<PageResult> = {}): PageResult => ({ url, flights: [], ...extra, problem: { kind, detail } });

  const src = topology.nodes.find((n) => n.id === nodeId);
  if (!src) return fail('address', 'This device is not in the network.');
  if (!host || port < 1 || port > 65535) return fail('address', 'That is not a web address.');
  if (src.config.powered === false || unpowered.includes(src.id)) return fail('network', 'This computer is switched off.');
  if (!addressesOf(topology, src, 4).length) return fail('network', 'This computer has no IP address.');

  const target = resolveName(topology, src, host, unpowered);
  if ('error' in target) return fail('dns', target.error);
  const dst = target.node ?? topology.nodes.find(isInternet);
  if (!dst) return fail('network', `Nothing in this network has the address ${target.ip}.`, { ip: target.ip });

  const family: Family = target.ip.includes(':') ? 6 : 4;
  const forward = tracePacket(topology, { srcNodeId: src.id, dstNodeId: dst.id, protocol: 'tcp', dstPort: port, family, unpoweredNodeIds: unpowered });
  const flights = [flightOf(forward, 'echo', `HTTP ${host}`)];
  if (!forward.success) {
    const refused = forward.hops.at(-1)?.action === 'port_closed';
    const blocked = forward.hops.at(-1)?.action.startsWith('firewall');
    return fail(refused ? 'refused' : blocked ? 'blocked' : 'network', forward.blockedBy ?? 'The request did not arrive.', { ip: target.ip, flights });
  }
  const back = returnPath(topology, src, dst, family, unpowered, forward);
  if (!back.ok) return fail('network', `The answer from ${nameOf(dst)} does not get back: ${back.back?.blockedBy ?? 'no route'}.`, { ip: target.ip, flights });

  const services = (dst.config.services ?? []).filter((s) => s.enabled && s.protocol === 'tcp');
  if (!services.some((s) => s.port === port) && !(dst.config.webPage && !dst.config.services?.length)) {
    return fail('refused', `${nameOf(dst)} has no web server on port ${port}.`, { ip: target.ip, flights });
  }
  flights.push(reversed(flights[0], 'reply', 'HTTP 200'));
  const page = dst.config.webPage;
  return { url, ip: target.ip, flights, page: { title: page?.title || 'It works!', body: page?.body ?? '', server: nameOf(dst) } };
}
