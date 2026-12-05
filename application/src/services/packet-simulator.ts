import { Packet, PacketStats } from '../types/index.js';
import { CLIENTS, DNS_SERVERS, GATEWAY, INTERNET, LOCAL_SERVERS } from './packet-sim-hosts.js';
import { pick, randFloat, randInt } from './packet-sim-helpers.js';
import {
  emitArpExchange,
  emitDhcpDora,
  emitDnsLookup,
  emitLldp,
  emitMdns,
  emitNtp,
  emitOspfHello,
  emitPingSession,
  emitSnmp,
  emitSsdp,
  emitStpBpdu,
  emitWebSession,
} from './packet-sim-flows.js';
import { takeDue, clearPending } from './packet-sim-schedule.js';

// ─────────────────────────────────────────────────────────────────────────────
// Realistic packet-capture simulator.
//
// Rather than emitting independent random packets, this models real *flows*:
//   • TCP connections with a correct 3-way handshake, consistent seq/ack that
//     advance by payload length, data exchange, and FIN teardown.
//   • DNS lookups that precede web connections, with matching transaction IDs.
//   • DHCP DORA, ARP request/reply, ICMP echo request/reply pairs.
//   • Correct L2 next-hop MACs (off-subnet traffic is addressed to the gateway).
//   • Real IPv4 / TCP / UDP / ICMP checksums computed over the actual bytes.
//   • Bursty, heavy-tailed session arrivals (self-similar-ish) instead of a flat
//     uniform inter-packet delay.
// ─────────────────────────────────────────────────────────────────────────────

// ── Capture state ────────────────────────────────────────────────────────────
let packetIdCounter = 1;
let captureStartTime = Date.now();
const packetBuffer: Packet[] = [];
let isCapturing = false;
let schedulerInterval: ReturnType<typeof setInterval> | null = null;

// Periodic control-plane next-due timestamps (ms epoch).
const nextDue: Record<string, number> = {};

// ── Packet assembly ──────────────────────────────────────────────────────────

// ── Session arrival (the realistic, bursty part) ─────────────────────────────
function startUserSession(at: number): void {
  const client = pick(CLIENTS);
  const roll = Math.random();

  if (roll < 0.55) {
    // Browse an internet site: DNS lookup first, then an HTTPS connection.
    const server = pick(INTERNET);
    const resolver = pick(DNS_SERVERS);
    const afterDns = emitDnsLookup(at, client, resolver, server.name, server.ip);
    emitWebSession(afterDns + randFloat(0.2, 2), client, server, true);
  } else if (roll < 0.75) {
    // Talk to a local server (intranet/file) — no DNS, plain or TLS.
    const server = pick(LOCAL_SERVERS);
    emitWebSession(at, client, server, Math.random() < 0.5);
  } else if (roll < 0.88) {
    // Ping something.
    emitPingSession(at, client, Math.random() < 0.5 ? GATEWAY : pick(INTERNET));
  } else {
    // Local discovery chatter.
    if (Math.random() < 0.5) emitMdns(at, client);
    else emitSsdp(at, client);
  }
}

// ── Scheduler ────────────────────────────────────────────────────────────────
const SCHED_TICK = 60; // ms between scheduler runs
const SESSION_RATE = 2.2; // avg user sessions per second

function due(key: string, now: number, intervalMs: number, jitter = 0): boolean {
  if (nextDue[key] === undefined) {
    nextDue[key] = now + Math.random() * intervalMs;
    return false;
  }
  if (now >= nextDue[key]) {
    nextDue[key] = now + intervalMs + (jitter ? randFloat(-jitter, jitter) : 0);
    return true;
  }
  return false;
}

function tick(): void {
  if (!isCapturing) return;
  const now = Date.now();

  // New user sessions — Poisson-ish with occasional bursts (heavy-tailed).
  const lambda = SESSION_RATE * (SCHED_TICK / 1000);
  let starts = 0;
  while (Math.random() < lambda && starts < 4) starts++; // base arrivals
  if (Math.random() < 0.06) starts += randInt(2, 5); // burst
  for (let i = 0; i < starts; i++) startUserSession(now + randFloat(0, SCHED_TICK));

  // Periodic control-plane traffic at realistic cadences.
  if (due('stp', now, 2000)) emitStpBpdu(now);
  if (due('ospf', now, 10000, 500)) emitOspfHello(now);
  if (due('lldp', now, 30000, 2000)) emitLldp(now);
  if (due('ntp', now, 64000, 4000)) emitNtp(now, pick(CLIENTS));
  if (due('snmp', now, 15000, 3000)) emitSnmp(now);
  if (due('arp', now, 4000, 1500)) emitArpExchange(now, pick(CLIENTS), GATEWAY);
  if (due('dhcp', now, 45000, 10000)) emitDhcpDora(now, pick(CLIENTS));

  // Flush everything whose scheduled time has arrived, in time order.
  const ready = takeDue(now);
  if (ready.length) {
    for (const { at, pkt } of ready) {
      pkt.id = packetIdCounter++;
      pkt.timestamp = at;
      pkt.relativeTime = parseFloat(((at - captureStartTime) / 1000).toFixed(6));
      packetBuffer.push(pkt);
      if (packetBuffer.length > 10000) packetBuffer.shift();
    }
  }
}

// ── Public API (unchanged) ───────────────────────────────────────────────────
export function startCapture(): void {
  if (isCapturing) return;
  isCapturing = true;
  captureStartTime = Date.now();
  packetIdCounter = 1;
  packetBuffer.length = 0;
  clearPending();
  for (const k of Object.keys(nextDue)) delete nextDue[k];

  // Seed an immediate representative burst so the UI is lively at once.
  const now = Date.now();
  emitStpBpdu(now);
  emitArpExchange(now + 5, CLIENTS[0], GATEWAY);
  emitDhcpDora(now + 10, CLIENTS[2]);
  startUserSession(now + 20);
  startUserSession(now + 30);
  emitPingSession(now + 40, CLIENTS[1], GATEWAY);

  schedulerInterval = setInterval(tick, SCHED_TICK);
}

export function stopCapture(): void {
  isCapturing = false;
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
  }
}

export function clearPackets(): void {
  packetBuffer.length = 0;
  clearPending();
  packetIdCounter = 1;
  captureStartTime = Date.now();
}

export function getPackets(since?: number, limit = 200): Packet[] {
  if (since !== undefined) return packetBuffer.filter((p) => p.id > since).slice(-limit);
  return packetBuffer.slice(-limit);
}

export function getPacketById(id: number): Packet | undefined {
  return packetBuffer.find((p) => p.id === id);
}

export function getStats(): PacketStats {
  const byProtocol: Record<string, number> = {};
  let bytesTotal = 0;
  for (const p of packetBuffer) {
    byProtocol[p.protocol] = (byProtocol[p.protocol] || 0) + 1;
    bytesTotal += p.length;
  }
  const duration = (Date.now() - captureStartTime) / 1000;
  return {
    total: packetBuffer.length,
    byProtocol,
    bytesTotal,
    startTime: captureStartTime,
    duration,
    packetsPerSecond: duration > 0 ? packetBuffer.length / duration : 0,
    bytesPerSecond: duration > 0 ? bytesTotal / duration : 0,
  };
}

export function isRunning(): boolean {
  return isCapturing;
}
