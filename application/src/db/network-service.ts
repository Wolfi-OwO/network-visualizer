import { BadRequestError } from '../lib/errors.js';
import { LIMITS, assertListWithinLimits, assertText } from '../lib/limits.js';
import { v4 as uuidv4 } from 'uuid';
import { TopologyModel } from './models/topology.model.js';
import { TopologyVersionModel } from './models/topology-version.model.js';
import { guestExpiry } from './models/guest-expiry.js';
import { buildDemoTopology } from './seed.js';
import { stripLinks, stripLinksAll } from '../lib/hateoas.js';
import type { NetworkTopology, NetworkNode, NetworkEdge } from '../types/index.js';
import { RunModel } from './models/run.model.js';

// Every operation is scoped to an owner (the user id, or a guest's own id) so
// nobody sees anybody else's topologies.

// Networks are read as plain objects and changed with single atomic updates. Hydrating a whole document for every
// request was most of the server's CPU under load, and read-modify-save lost one of two simultaneous edits.
const HIDDEN = '-_id -__v -isDefault -ownerId -expiresAt';

async function findOne(filter: Record<string, unknown>): Promise<NetworkTopology | null> {
  return (await TopologyModel.findOne(filter).select(HIDDEN).lean()) as unknown as NetworkTopology | null;
}

function toTopology(doc: { toJSON(): unknown }): NetworkTopology {
  return doc.toJSON() as NetworkTopology;
}

// ── Topology collection ───────────────────────────────────────────────────────
// `persist: false` answers with the starter network without storing it: a caller that sends no cookie can never come
// back for it, and storing one per such request would fill the database with every crawler's copy.
// Built once: every new visitor gets the same network under a new id.
let template: NetworkTopology | undefined;
function starter(): NetworkTopology {
  template ??= buildDemoTopology();
  const now = Date.now();
  return { ...structuredClone(template), id: uuidv4(), createdAt: now, updatedAt: now };
}

// A page asks for the list and the default network at once. Without sharing the call, a new owner gets two copies.
const creating = new Map<string, Promise<NetworkTopology>>();

export function getOrCreateDefault(
  ownerId: string,
  { persist = true } = {},
): Promise<NetworkTopology> {
  if (!persist) return findOrCreate(ownerId, false);
  let call = creating.get(ownerId);
  if (!call) {
    call = findOrCreate(ownerId, true).finally(() => creating.delete(ownerId));
    creating.set(ownerId, call);
  }
  return call;
}

async function findOrCreate(ownerId: string, persist: boolean): Promise<NetworkTopology> {
  const existing = await findOne({ ownerId, isDefault: true });
  if (existing) return existing;
  const topology = starter();
  if (!persist) return topology;
  // Written straight through the driver: casting a whole network through Mongoose was the dearest part of a first visit.
  await TopologyModel.collection.insertOne({
    ...topology,
    ownerId,
    isDefault: true,
    ...(ownerId.startsWith('guest:') && { expiresAt: guestExpiry() }),
  });
  return topology;
}

// Guests this process has renewed recently. Without it every request of every guest costs two extra writes.
const renewed = new Set<string>();
setInterval(() => renewed.clear(), 12 * 60 * 60 * 1000).unref();

/** Keep a returning guest's data alive. Asks the database at most twice a day per guest. */
export async function renewGuestData(ownerId: string): Promise<void> {
  if (renewed.has(ownerId)) return;
  const expiresAt = guestExpiry();
  const stale = { ownerId, expiresAt: { $lt: new Date(expiresAt.getTime() - 24 * 60 * 60 * 1000) } };
  await Promise.all([
    TopologyModel.updateMany(stale, { expiresAt }),
    TopologyVersionModel.updateMany(stale, { expiresAt }),
    RunModel.updateMany(stale, { expiresAt }),
  ]);
  renewed.add(ownerId);
}

export async function getAllTopologies(ownerId: string): Promise<NetworkTopology[]> {
  const docs = await TopologyModel.find({ ownerId }).sort({ createdAt: 1 }).select(HIDDEN).lean();
  return docs as unknown as NetworkTopology[];
}

export async function getTopology(id: string, ownerId: string): Promise<NetworkTopology | null> {
  return findOne({ id, ownerId });
}

export async function createTopology(
  name: string,
  description: string | undefined,
  ownerId: string,
): Promise<NetworkTopology> {
  assertText('name', name, LIMITS.nameLength);
  assertText('description', description, LIMITS.descriptionLength);
  if ((await TopologyModel.countDocuments({ ownerId })) >= LIMITS.networksPerOwner) {
    throw new BadRequestError(`At most ${LIMITS.networksPerOwner} networks, delete one first`);
  }
  const now = Date.now();
  const doc = await TopologyModel.create({
    id: uuidv4(),
    ownerId,
    name,
    description,
    nodes: [],
    edges: [],
    createdAt: now,
    updatedAt: now,
  });
  return toTopology(doc);
}

export async function updateTopology(
  id: string,
  updates: Partial<NetworkTopology>,
  ownerId: string,
): Promise<NetworkTopology | null> {
  assertText('name', updates.name, LIMITS.nameLength);
  assertText('description', updates.description, LIMITS.descriptionLength);
  if (updates.nodes !== undefined) assertListWithinLimits('nodes', updates.nodes);
  if (updates.edges !== undefined) assertListWithinLimits('edges', updates.edges);
  const set: Record<string, unknown> = { updatedAt: Date.now() };
  if (updates.name !== undefined) set.name = updates.name;
  if (updates.description !== undefined) set.description = updates.description;
  if (updates.difficulty !== undefined) set.difficulty = updates.difficulty;
  // Nodes/edges are Schema.Types.Mixed (topology.model.ts) — saved as-is, so
  // any `_links` a caller round-tripped from a GET (or restored from an old
  // snapshot saved before this guard existed) is stripped right here at the
  // write boundary, not trusted to every caller (handlers, restoreVersion, …).
  if (updates.nodes !== undefined) set.nodes = stripLinksAll(updates.nodes as unknown[]);
  if (updates.edges !== undefined) set.edges = stripLinksAll(updates.edges as unknown[]);
  const doc = await TopologyModel.findOneAndUpdate(
    { id, ownerId },
    { $set: set },
    { returnDocument: 'after', runValidators: true },
  )
    .select(HIDDEN)
    .lean();
  return doc as unknown as NetworkTopology | null;
}

export async function deleteTopology(id: string, ownerId: string): Promise<boolean> {
  const res = await TopologyModel.deleteOne({ id, ownerId });
  return res.deletedCount > 0;
}

/** Every version snapshot an owner has, for the Art. 15/20 data export. */
export async function getAllVersions(ownerId: string): Promise<unknown[]> {
  const docs = await TopologyVersionModel.find({ ownerId }).sort({ topologyId: 1, version: 1 });
  return docs.map((d) => d.toJSON());
}

/**
 * Remove every topology and version snapshot an owner has, in one go —
 * account deletion (Art. 17 DSGVO), not the single-topology delete above.
 */
export async function deleteAllTopologies(ownerId: string): Promise<void> {
  await Promise.all([
    TopologyModel.deleteMany({ ownerId }),
    TopologyVersionModel.deleteMany({ ownerId }),
  ]);
}

// ── Nodes and edges ───────────────────────────────────────────────────────────
type List = 'nodes' | 'edges';

async function addItem<T extends object>(
  list: List,
  topologyId: string,
  item: T,
  ownerId: string,
): Promise<(T & { id: string }) | null> {
  const added = { ...stripLinks(item), id: uuidv4() } as T & { id: string };
  const doc = await TopologyModel.findOne({ id: topologyId, ownerId }).select(list).lean();
  if (!doc) return null;
  assertListWithinLimits(list, [...((doc[list] as unknown[] | undefined) ?? []), added]);
  const res = await TopologyModel.updateOne(
    { id: topologyId, ownerId },
    { $push: { [list]: added }, $set: { updatedAt: Date.now() } },
  );
  return res.matchedCount ? added : null;
}

async function updateItem<T extends { id: string }>(
  list: List,
  topologyId: string,
  itemId: string,
  updates: Partial<T>,
  ownerId: string,
): Promise<T | null> {
  const doc = await TopologyModel.findOne({ id: topologyId, ownerId }).select(list).lean();
  const current = (doc?.[list] as T[] | undefined)?.find((i) => i.id === itemId);
  if (!current) return null;
  const merged = { ...current, ...stripLinks(updates), id: itemId };
  assertListWithinLimits(
    list,
    (doc![list] as T[]).map((i) => (i.id === itemId ? merged : i)),
  );
  const res = await TopologyModel.updateOne(
    { id: topologyId, ownerId, [`${list}.id`]: itemId },
    { $set: { [`${list}.$`]: merged, updatedAt: Date.now() } },
  );
  return res.matchedCount ? merged : null;
}

export function addNode(topologyId: string, node: Omit<NetworkNode, 'id'>, ownerId: string) {
  return addItem('nodes', topologyId, node, ownerId) as Promise<NetworkNode | null>;
}

export function updateNode(
  topologyId: string,
  nodeId: string,
  updates: Partial<NetworkNode>,
  ownerId: string,
) {
  return updateItem<NetworkNode>('nodes', topologyId, nodeId, updates, ownerId);
}

export async function deleteNode(
  topologyId: string,
  nodeId: string,
  ownerId: string,
): Promise<boolean> {
  const res = await TopologyModel.updateOne(
    { id: topologyId, ownerId, 'nodes.id': nodeId },
    {
      $pull: { nodes: { id: nodeId }, edges: { $or: [{ source: nodeId }, { target: nodeId }] } },
      $set: { updatedAt: Date.now() },
    },
  );
  return res.matchedCount > 0;
}

export function addEdge(topologyId: string, edge: Omit<NetworkEdge, 'id'>, ownerId: string) {
  return addItem('edges', topologyId, edge, ownerId) as Promise<NetworkEdge | null>;
}

export function updateEdge(
  topologyId: string,
  edgeId: string,
  updates: Partial<NetworkEdge>,
  ownerId: string,
) {
  return updateItem<NetworkEdge>('edges', topologyId, edgeId, updates, ownerId);
}

export async function deleteEdge(
  topologyId: string,
  edgeId: string,
  ownerId: string,
): Promise<boolean> {
  const res = await TopologyModel.updateOne(
    { id: topologyId, ownerId, 'edges.id': edgeId },
    { $pull: { edges: { id: edgeId } }, $set: { updatedAt: Date.now() } },
  );
  return res.matchedCount > 0;
}
