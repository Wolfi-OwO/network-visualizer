import type { Packet } from '../types/index.js';

// Scheduled-but-not-yet-emitted packets (id assigned at flush time, in order).
interface Pending {
  at: number;
  pkt: Packet;
}
let pending: Pending[] = [];

export function schedule(at: number, pkt: Packet): void {
  pending.push({ at, pkt });
}

/** Removes and returns every packet due at `now`, oldest first. */
export function takeDue(now: number): Pending[] {
  const due = pending.filter((p) => p.at <= now).sort((a, b) => a.at - b.at);
  pending = pending.filter((p) => p.at > now);
  return due;
}

export function clearPending(): void {
  pending = [];
}
