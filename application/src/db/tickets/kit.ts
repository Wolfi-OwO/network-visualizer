// Helpers for the larger tickets. A ticket is a healthy network plus a list of faults; the faults are the answer,
// so they stay on the server. Every fault is something the builder's settings panels can undo.

import type { NetworkNode, NetworkNodeConfig, FirewallRule, DnsRecord } from '../../types/index.js';
import { Sketch, iface, maskOf, route, service } from '../example-kit.js';
import type { Challenge, Goal } from '../challenges.js';

export type Fault = (s: Sketch) => void;
/** [port name, IPv4 address, prefix length, IPv6 with prefix] */
export type Port = [string, string, number, string?];
/** [destination, prefix length, next hop] */
export type Route = [string, number, string];

export const ticket = (
  key: string,
  name: string,
  level: Challenge['level'],
  story: string,
  build: (s: Sketch) => void,
  goals: Goal[],
  faults: Fault[],
): Challenge => ({ key, name, level, story, build, goals, faults });

export const ping = (text: string, from: string, to: string): Goal => ({ text, from, to });
export const ping6 = (text: string, from: string, to: string): Goal => ({ text, from, to, family: 6 });
export const open = (text: string, from: string, to: string, port: number): Goal => ({ text, from, to, port });
export const closed = (text: string, from: string, to: string, port: number): Goal => ({ text, from, to, port, blocked: true });
export const byName = (text: string, from: string, to: string, name: string, port?: number): Goal => ({ text, from, to, name, ...(port ? { port } : {}) });

/** A router or firewall that forwards only by its ports and its table. */
export function router(
  s: Sketch,
  id: string,
  label: string,
  x: number,
  y: number,
  ports: Port[],
  routes: Route[],
  config: NetworkNodeConfig = {},
  type: NetworkNode['type'] = 'router',
): void {
  s.add(id, type, label, x, y, {
    staticRouting: true,
    interfaces: ports.map(([name, ip, prefix, v6]) => ({ ...iface(name, ip, prefix), ...(v6 ? { ipv6: v6 } : {}) })),
    routingTable: routes.map(([destination, prefix, gateway]) => {
      const out = ports.find(([, ip, p]) => sameNet(ip, gateway, p));
      return route(destination, prefix, gateway, out?.[0] ?? ports[0][0], prefix === 0 ? 'default' : 'static');
    }),
    ...config,
  });
}

const bits = (ip: string) => ip.split('.').reduce((a, o) => (a << 8) | Number(o), 0) >>> 0;
const sameNet = (a: string, b: string, prefix: number) => (bits(a) ^ bits(b)) >>> (32 - prefix) === 0;

/** A host with a fixed address and default gateway. */
export function host(
  s: Sketch,
  id: string,
  type: NetworkNode['type'],
  label: string,
  x: number,
  y: number,
  ip: string,
  gateway: string,
  config: NetworkNodeConfig = {},
  prefix = 24,
): void {
  s.host(id, type, label, x, y, { ip, prefix, gw: gateway }, config);
}

export const listening = (...ports: [string, number][]): NetworkNodeConfig => ({
  services: ports.map(([name, port]) => service(name, port)),
});

// ── Faults ────────────────────────────────────────────────────────────────────

const node = (s: Sketch, id: string): NetworkNode => {
  const found = s.nodes.find((n) => n.id === id);
  if (!found) throw new Error(`No node ${id}`);
  return found;
};
const config = (id: string, change: (c: NetworkNodeConfig, s: Sketch) => void): Fault => (s) => change(node(s, id).config, s);
const port = (id: string, index: number, patch: Record<string, unknown>): Fault =>
  config(id, (c) => {
    c.interfaces = c.interfaces!.map((i, n) => (n === index ? { ...i, ...patch } : i));
  });

export const address = (id: string, ip: string, index = 0): Fault => port(id, index, { ipAddress: ip });
export const mask = (id: string, prefix: number, index = 0): Fault => port(id, index, { subnetMask: maskOf(prefix), cidr: `/${prefix}` });
export const vlan = (id: string, value: number): Fault => port(id, 0, { vlan: value });
export const v6 = (id: string, value: string | undefined, index = 0): Fault => port(id, index, { ipv6: value });
export const v6Gateway = (id: string, value: string | undefined): Fault => port(id, 0, { ipv6Gateway: value });
export const gateway = (id: string, value: string): Fault =>
  config(id, (c) => {
    c.routingTable = c.routingTable!.map((r) => (r.type === 'default' ? { ...r, gateway: value } : r));
  });
export const powerOff = (id: string): Fault => config(id, (c) => { c.powered = false; });
export const cableDown = (a: string, b: string): Fault => (s) => {
  const edge = s.edges.find((e) => e.id === `e-${a}-${b}`);
  if (!edge) throw new Error(`No cable ${a}-${b}`);
  edge.config.status = 'down';
};

/** Changes the route to `destination`; `null` deletes it. */
export const routeTo = (id: string, destination: string, patch: { destination?: string; prefix?: number; gateway?: string } | null): Fault =>
  config(id, (c) => {
    if (!c.routingTable!.some((r) => r.destination === destination)) throw new Error(`No route ${destination} on ${id}`);
    c.routingTable = c.routingTable!.flatMap((r) => {
      if (r.destination !== destination) return [r];
      if (!patch) return [];
      return [{ ...r, destination: patch.destination ?? r.destination, mask: patch.prefix === undefined ? r.mask : maskOf(patch.prefix), gateway: patch.gateway ?? r.gateway }];
    });
  });

export const ruleChange = (id: string, priority: number, patch: Partial<FirewallRule>): Fault =>
  config(id, (c) => {
    if (!c.firewallRules!.some((r) => r.priority === priority)) throw new Error(`No rule ${priority}`);
    c.firewallRules = c.firewallRules!.map((r) => (r.priority === priority ? { ...r, ...patch } : r));
  });
export const ruleAdd = (id: string, added: FirewallRule): Fault => config(id, (c) => { c.firewallRules = [...c.firewallRules!, added]; });

export const dhcpPool = (id: string, patch: Record<string, unknown>): Fault => config(id, (c) => { c.dhcp = { ...c.dhcp!, ...patch }; });
export const relayOff = (id: string): Fault => config(id, (c) => { c.dhcpRelay = false; });
export const dnsOff = (id: string): Fault => config(id, (c) => { c.dns = { ...c.dns!, enabled: false }; });
export const record = (id: string, hostname: string, patch: Partial<DnsRecord>): Fault =>
  config(id, (c) => {
    if (!c.dns!.records.some((r) => r.hostname === hostname)) throw new Error(`No record ${hostname}`);
    c.dns = { ...c.dns!, records: c.dns!.records.map((r) => (r.hostname === hostname ? { ...r, ...patch } : r)) };
  });
export const recordAdd = (id: string, hostname: string, value: string): Fault =>
  config(id, (c) => { c.dns = { ...c.dns!, records: [...c.dns!.records, { id: `dns-old-${hostname}`, hostname, type: 'A', value, ttl: 3600 }] }; });
