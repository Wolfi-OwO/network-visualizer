// Stateless simulation: the network travels with the request, so a shared link or a challenge works
// without an account and without saving anything.

import type { Request, Response } from 'express';
import type { NetworkEdge, NetworkNode, NetworkTopology } from '../types/index.js';
import { BadRequestError, NotFoundError } from '../lib/errors.js';
import { assertListWithinLimits } from '../lib/limits.js';
import { runCommand, type Neighbor } from '../services/shell-service.js';
import { loadPage } from '../services/laptop-service.js';
import { tracePacket, type SendPacketRequest } from '../services/packet-sender-service.js';
import { checkChallenge, getChallenge, listChallenges } from '../services/challenge-service.js';
import { ownerOf } from '../middlewares/auth.js';
import { finishRun, startRun } from '../db/run-service.js';

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const listOf = (v: unknown) => v === undefined || (Array.isArray(v) && v.every(record));

/** Accepts only the shape the engine walks, so a hand-written request gets a 400 and not a crash. */
export function readTopology(body: unknown): NetworkTopology {
  if (!record(body) || !Array.isArray(body.nodes) || !Array.isArray(body.edges)) throw new BadRequestError('nodes and edges are required');
  assertListWithinLimits('nodes', body.nodes);
  assertListWithinLimits('edges', body.edges);
  const nodeOk = (n: unknown) =>
    record(n) && typeof n.id === 'string' && typeof n.type === 'string' && typeof n.label === 'string' && record(n.config) &&
    ['interfaces', 'routingTable', 'firewallRules', 'services'].every((k) => listOf((n.config as Record<string, unknown>)[k]));
  const edgeOk = (e: unknown) => record(e) && typeof e.id === 'string' && typeof e.source === 'string' && typeof e.target === 'string' && record(e.config);
  if (!body.nodes.every(nodeOk) || !body.edges.every(edgeOk)) throw new BadRequestError('Malformed node or edge');
  return { id: 'unsaved', name: 'unsaved', createdAt: 0, updatedAt: 0, nodes: body.nodes as NetworkNode[], edges: body.edges as NetworkEdge[] };
}

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** A request that passes the shape check can still carry a wrong field type deep inside. */
function guarded<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof TypeError) throw new BadRequestError('Malformed network');
    throw error;
  }
}

// POST /api/simulate/pages — open one address in a computer's browser.
export function createPage(req: Request, res: Response): void {
  const topology = readTopology(req.body);
  const { nodeId, address, unpoweredNodeIds } = req.body;
  if (typeof nodeId !== 'string' || typeof address !== 'string' || address.length > 200) throw new BadRequestError('nodeId and address (at most 200 characters) are required');
  res.status(201).json(guarded(() => loadPage(topology, nodeId, address, strings(unpoweredNodeIds))));
}

// POST /api/simulate/commands — run one command on one device.
export function createCommand(req: Request, res: Response): void {
  const topology = readTopology(req.body);
  const { nodeId, line, unpoweredNodeIds, neighbors } = req.body;
  if (typeof nodeId !== 'string' || typeof line !== 'string' || line.length > 200) throw new BadRequestError('nodeId and line (at most 200 characters) are required');
  const cache = Array.isArray(neighbors)
    ? neighbors.slice(0, 500).filter((n): n is Neighbor => record(n) && (n.family === 4 || n.family === 6) && typeof n.ip === 'string' && typeof n.mac === 'string')
    : [];
  res.status(201).json(guarded(() => runCommand(topology, nodeId, line, { unpowered: strings(unpoweredNodeIds), cache })));
}

// POST /api/simulate/traces — the packet sender on a network that is not saved.
export function createSimulatedTrace(req: Request, res: Response): void {
  const topology = readTopology(req.body);
  const { srcNodeId, dstNodeId, protocol, srcPort, dstPort, ttl, unpoweredNodeIds } = req.body as SendPacketRequest;
  if (typeof srcNodeId !== 'string' || typeof dstNodeId !== 'string' || !['tcp', 'udp', 'icmp'].includes(protocol)) {
    throw new BadRequestError('srcNodeId, dstNodeId, and protocol are required');
  }
  const off = new Set(strings(unpoweredNodeIds));
  const effective = { ...topology, nodes: topology.nodes.map((n) => (off.has(n.id) ? { ...n, config: { ...n.config, powered: false } } : n)) };
  res.status(201).json(guarded(() => tracePacket(effective, { srcNodeId, dstNodeId, protocol, srcPort, dstPort, ttl })));
}

// GET /api/challenges
export function getChallenges(_req: Request, res: Response): void {
  res.json({ items: listChallenges() });
}

// POST /api/challenges/:key/runs — the broken network to load. Asking for it starts the clock, which is why there is
// no plain GET: a network you can read before the clock runs makes every time on the board worthless.
export async function createRun(req: Request, res: Response): Promise<void> {
  const challenge = getChallenge(String(req.params.key));
  if (!challenge) throw new NotFoundError('Challenge not found');
  const run = await startRun(ownerOf(req), challenge.key);
  res.status(201).json({ ...challenge, run });
}

// POST /api/challenges/:key/checks — does this network meet the goals?
export async function createCheck(req: Request, res: Response): Promise<void> {
  const key = String(req.params.key);
  const topology = readTopology(req.body);
  const result = guarded(() => checkChallenge(key, topology, strings(req.body.unpoweredNodeIds)));
  if (!result) throw new NotFoundError('Challenge not found');
  const run = result.solved && result.sameWiring ? await finishRun(ownerOf(req), key) : undefined;
  res.status(201).json({ ...result, run });
}
