import { Host } from './packet-sim-hosts.js';

// ── Small helpers ────────────────────────────────────────────────────────────
export function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
export function randFloat(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}
export function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}
export function hex16(n: number): string {
  return `0x${(n & 0xffff).toString(16).padStart(4, '0')}`;
}
export function ipToOctets(ip: string): number[] {
  return ip.split('.').map(Number);
}
export function macToBytes(mac: string): number[] {
  return mac.split(':').map((h) => parseInt(h, 16));
}
export function isLocal(ip: string): boolean {
  return ip.startsWith('10.0.0.');
}

// Round-trip time (ms) between two endpoints: tiny on the LAN, larger off-net.
export function rtt(a: Host, b: Host): number {
  const offNet =
    a.kind === 'internet' || b.kind === 'internet' || a.kind === 'dns' || b.kind === 'dns';
  return offNet ? randFloat(8, 45) : randFloat(0.2, 1.4);
}
