// How an end host actually gets a packet off its own link: the segment it shares, the addresses it has in
// both IP versions, and the mistakes (mask, gateway, duplicate address) that stop it. The trace engine,
// the device command line and the challenge checks all ask here, so they cannot disagree.

import type { NetworkInterface, NetworkNode, NetworkTopology, RoutingTableEntry } from '../types/index.js';
import { formatIpv6, inPrefix, linkLocal, parseIpv6, parseIpv6Cidr, slaac } from '../lib/ipv6.js';

export type Family = 4 | 6;

const L3 = new Set(['router', 'l3switch', 'firewall']);
const INTERNET = new Set(['cloud', 'www', 'isp']);
export const isL3 = (n: NetworkNode) => L3.has(n.type);
export const isInternet = (n: NetworkNode) => INTERNET.has(n.type);
/** Anything that is not forwarding for others: it has a mask and, to leave its link, a gateway. */
const L2 = new Set(['switch', 'hub', 'wifiap', 'wifi_repeater', 'mesh_router', 'mesh_satellite']);
export const isHost = (n: NetworkNode) => !isL3(n) && !isInternet(n) && !L2.has(n.type);

export const nameOf = (n: NetworkNode) => n.config.hostname || n.label || n.id;
const primary = (n: NetworkNode): NetworkInterface | undefined => n.config.interfaces?.[0];

/** A data link that can carry frames: not a power line, not switched off. */
export function isDataLink(e: NetworkTopology['edges'][number]): boolean {
  return e.config.medium !== 'power' && e.config.status !== 'down';
}

export function ipToInt(ip: string): number {
  return ip.split('.').reduce((acc, o) => (acc << 8) | parseInt(o, 10), 0) >>> 0;
}

export function maskToPrefix(mask: string | undefined): number {
  if (!mask) return 24;
  return ipToInt(mask).toString(2).replace(/0/g, '').length;
}

export function prefixOf(i: NetworkInterface): number {
  const fromCidr = i.cidr ? parseInt(i.cidr.replace('/', ''), 10) : NaN;
  return Number.isNaN(fromCidr) ? maskToPrefix(i.subnetMask) : fromCidr;
}

export function inSubnet(ip: string, net: string, prefix: number): boolean {
  const mask = prefix <= 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return ((ipToInt(ip) & mask) >>> 0) === ((ipToInt(net) & mask) >>> 0);
}

export function defaultRoute(n: NetworkNode): RoutingTableEntry | undefined {
  return n.config.routingTable?.find((r) => r.type === 'default' || (r.destination === '0.0.0.0' && maskToPrefix(r.mask) === 0));
}

/** Everything that hears a broadcast from `start`: it spreads through L2 devices and stops at L3 devices. */
export function segmentOf(topology: NetworkTopology, start: string): NetworkNode[] {
  const byId = new Map(topology.nodes.map((n) => [n.id, n]));
  const links = new Map<string, string[]>();
  for (const e of topology.edges) {
    if (!isDataLink(e)) continue;
    links.set(e.source, [...(links.get(e.source) ?? []), e.target]);
    links.set(e.target, [...(links.get(e.target) ?? []), e.source]);
  }
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const id = queue.shift()!;
    const node = byId.get(id);
    if (!node || (id !== start && (isL3(node) || isInternet(node))) || node.config.powered === false) continue;
    for (const next of links.get(id) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return [...seen].filter((id) => id !== start).flatMap((id) => byId.get(id) ?? []);
}

export interface V6Config {
  linkLocal?: string;
  address?: string;
  prefix: number;
  /** Default gateway: typed in, or the advertising router's link-local address. */
  gateway?: string;
  /** True when the address was formed from a router advertisement. */
  auto: boolean;
}

/** A node's IPv6 settings. Without a typed address a host listens for a router on its link (SLAAC). */
export function ipv6Of(topology: NetworkTopology, node: NetworkNode): V6Config {
  const iface = primary(node);
  const mac = iface?.macAddress;
  const local = mac ? linkLocal(mac) : undefined;
  const typed = parseIpv6Cidr(iface?.ipv6);
  if (typed) {
    const gw = iface?.ipv6Gateway ? parseIpv6(iface.ipv6Gateway) : null;
    return { linkLocal: local, address: formatIpv6(typed.bytes), prefix: typed.prefix, gateway: gw ? formatIpv6(gw) : undefined, auto: false };
  }
  if (isHost(node) && mac) {
    for (const router of segmentOf(topology, node.id).filter((n) => isL3(n) && n.config.powered !== false)) {
      // Only the router's port on this link advertises here. Cables are not tied to ports in the model, so the
      // IPv4 subnet tells which port it is.
      const facing = iface?.ipAddress
        ? router.config.interfaces?.find((i) => i.ipAddress && inSubnet(iface.ipAddress!, i.ipAddress, prefixOf(i)))
        : undefined;
      const advertised = (facing ? [facing] : (router.config.interfaces ?? [])).find((i) => parseIpv6Cidr(i.ipv6)?.prefix === 64);
      const net = parseIpv6Cidr(advertised?.ipv6);
      if (net) {
        return { linkLocal: local, address: slaac(net, mac), prefix: 64, gateway: advertised?.macAddress ? linkLocal(advertised.macAddress) : formatIpv6(net.bytes), auto: true };
      }
    }
  }
  return { linkLocal: local, prefix: 64, auto: false };
}

/** Every address a node answers to, in the given family. */
export function addressesOf(topology: NetworkTopology, node: NetworkNode, family: Family): string[] {
  const all = node.config.interfaces ?? [];
  if (family === 4) return all.flatMap((i) => i.ipAddress || []);
  const typed = all.slice(1).flatMap((i) => {
    const p = parseIpv6Cidr(i.ipv6);
    return p ? [formatIpv6(p.bytes)] : [];
  });
  const own = ipv6Of(topology, node);
  return [own.address, own.linkLocal, ...typed].flatMap((a) => a || []);
}

export interface DeliveryProblem {
  reason: string;
  blockedBy: string;
}

/**
 * Why `src` cannot hand a packet for `dst` to the network, or null when it can. `l3OnPath` are the
 * routing devices between the two.
 */
export function deliveryProblem(
  topology: NetworkTopology,
  src: NetworkNode,
  dst: NetworkNode,
  l3OnPath: NetworkNode[],
  family: Family,
): DeliveryProblem | null {
  if (!isHost(src)) return null;
  const name = nameOf(src);

  if (family === 6) {
    const mine = ipv6Of(topology, src);
    const theirs = ipv6Of(topology, dst);
    if (!mine.address) {
      return { reason: `${name} has no global IPv6 address: no router on its link advertises a prefix and none is typed in`, blockedBy: 'No IPv6 address' };
    }
    const target = theirs.address ? parseIpv6(theirs.address) : null;
    if (!target) return null;
    const onLink = inPrefix(target, { bytes: parseIpv6(mine.address)!, prefix: mine.prefix });
    if (onLink) {
      return l3OnPath.length && !inPrefix(parseIpv6(mine.address)!, { bytes: target, prefix: theirs.prefix })
        ? { reason: `${name} treats ${theirs.address} as on its own link (/${mine.prefix}), but it is behind a router: the neighbor solicitation gets no answer`, blockedBy: 'Wrong IPv6 prefix' }
        : null;
    }
    if (!l3OnPath.length) return null;
    if (!mine.gateway) return { reason: `${name} has no IPv6 default gateway`, blockedBy: 'No IPv6 gateway' };
    const routerAddresses = l3OnPath.flatMap((r) => (r.config.interfaces ?? []).flatMap((i) => {
      const p = parseIpv6Cidr(i.ipv6);
      return [...(p ? [formatIpv6(p.bytes)] : []), ...(i.macAddress ? [linkLocal(i.macAddress)] : [])];
    }));
    return routerAddresses.length && !routerAddresses.includes(mine.gateway)
      ? { reason: `Nobody answers the neighbor solicitation for gateway ${mine.gateway}`, blockedBy: 'Wrong IPv6 gateway' }
      : null;
  }

  const iface = primary(src);
  const target = primary(dst);
  if (!iface?.ipAddress) return null;

  const twin = segmentOf(topology, src.id).find((n) => !isInternet(n) && n.config.powered !== false && n.config.interfaces?.some((i) => i.ipAddress === iface.ipAddress));
  if (twin) {
    return { reason: `Duplicate address: ${nameOf(twin)} on the same link also uses ${iface.ipAddress}, so replies go to the wrong device`, blockedBy: 'Duplicate IP address' };
  }

  const prefix = prefixOf(iface);
  const dstIp = target?.ipAddress;
  const onLink = dstIp ? inSubnet(dstIp, iface.ipAddress, prefix) : false;
  if (!l3OnPath.length) return null;
  if (onLink) {
    // A router with a built-in switch joins hosts of one subnet; it is only a mistake when the far side disagrees.
    return dstIp && target && !inSubnet(iface.ipAddress, dstIp, prefixOf(target))
      ? { reason: `${name} thinks ${dstIp} is on its own link (/${prefix}), so it asks for it by ARP. It is behind a router, which does not forward ARP: check the subnet mask`, blockedBy: 'Wrong subnet mask' }
      : null;
  }
  const gateway = defaultRoute(src)?.gateway;
  // A host drawn without any routing table has no gateway setting to get wrong; an emptied one does.
  if (!gateway && !src.config.routingTable) return null;
  if (!gateway) return { reason: `${name} has no default gateway, so it cannot reach another subnet`, blockedBy: 'No default gateway' };
  if (!inSubnet(gateway, iface.ipAddress, prefix)) {
    return { reason: `Gateway ${gateway} is outside ${name}'s subnet (${iface.ipAddress}/${prefix})`, blockedBy: 'Gateway outside subnet' };
  }
  const known = l3OnPath.flatMap((r) => (r.config.interfaces ?? []).flatMap((i) => i.ipAddress || []));
  return known.length && !known.includes(gateway)
    ? { reason: `Nobody answers ARP for gateway ${gateway}: no router on the way has that address`, blockedBy: 'Wrong default gateway' }
    : null;
}
