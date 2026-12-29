import { BadRequestError } from './errors.js';

/**
 * Size limits for stored topologies. Anonymous visitors can write topologies, and validation, control-plane and
 * trace work grows with the square of what is in one, so an unbounded document can stall the single server process
 * and fill the database. The ready-made examples stay far below every number here.
 */
export const LIMITS = {
  nodes: 500,
  edges: 1000,
  /** Longest single list inside one device or link config (interfaces, routes, firewall rules, ...). */
  listLength: 256,
  /** All list entries of one node or edge array together; bounds the quadratic passes. */
  listEntries: 5000,
  bytes: 1_000_000,
  nameLength: 200,
  descriptionLength: 2000,
  networksPerOwner: 100,
  versionsPerNetwork: 50,
} as const;

function countEntries(root: unknown): number {
  let entries = 0;
  // An explicit stack: a deeply nested body must not overflow the call stack.
  const stack: unknown[] = [root];
  while (stack.length) {
    const value = stack.pop();
    if (value === null || typeof value !== 'object') continue;
    if (Array.isArray(value)) {
      if (value !== root && value.length > LIMITS.listLength) {
        throw new BadRequestError(`A list may hold at most ${LIMITS.listLength} entries`);
      }
      entries += value.length;
    }
    for (const child of Object.values(value)) stack.push(child);
  }
  return entries;
}

export function assertListWithinLimits(kind: 'nodes' | 'edges', list: unknown[]): void {
  if (list.length > LIMITS[kind]) {
    throw new BadRequestError(`A network may hold at most ${LIMITS[kind]} ${kind}`);
  }
  if (countEntries(list) - list.length > LIMITS.listEntries) {
    throw new BadRequestError(`The ${kind} hold too many list entries`);
  }
  if (Buffer.byteLength(JSON.stringify(list)) > LIMITS.bytes) {
    throw new BadRequestError(`The ${kind} are too large`);
  }
}

export function assertText(field: string, value: unknown, max: number): void {
  if (value !== undefined && value !== null && (typeof value !== 'string' || value.length > max)) {
    throw new BadRequestError(`${field} must be text of at most ${max} characters`);
  }
}
