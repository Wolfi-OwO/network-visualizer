import { randomBytes } from 'node:crypto';
import { config } from '../config/index.js';
import { ShareModel } from './models/share.model.js';
import { ConflictError } from '../lib/errors.js';
import type { NetworkTopology } from '../types/index.js';

export const MAX_SHARES_PER_OWNER = 20;
const DAY = 24 * 60 * 60 * 1000;

const expiry = () => new Date(Date.now() + config.shareRetentionDays * DAY);

export async function createShare(
  ownerId: string,
  network: Pick<NetworkTopology, 'name' | 'difficulty' | 'nodes' | 'edges'>,
) {
  if ((await ShareModel.countDocuments({ ownerId })) >= MAX_SHARES_PER_OWNER) {
    // Replacing the oldest silently would break a link somebody already sent out.
    throw new ConflictError(`You already have ${MAX_SHARES_PER_OWNER} links. Delete one to make another.`);
  }
  // 72 random bits: knowing the id is the permission to read, so it must not be guessable.
  const id = randomBytes(9).toString('base64url');
  const doc = await ShareModel.create({ ...network, id, ownerId, createdAt: Date.now(), expiresAt: expiry() });
  return { id, name: doc.name, createdAt: doc.createdAt, expiresAt: doc.expiresAt };
}

/** Opening a link keeps it alive. Written at most once a day per link. */
export async function openShare(id: string) {
  const doc = await ShareModel.findOne({ id, expiresAt: { $gt: new Date() } }).lean();
  if (!doc) return undefined;
  const fresh = expiry();
  if (doc.expiresAt.getTime() < fresh.getTime() - DAY) await ShareModel.updateOne({ id }, { expiresAt: fresh });
  return { id: doc.id, name: doc.name, difficulty: doc.difficulty, nodes: doc.nodes, edges: doc.edges };
}

export async function listShares(ownerId: string) {
  return ShareModel.find({ ownerId }).sort({ createdAt: -1 }).select('-_id id name createdAt expiresAt').lean();
}

export async function deleteShare(id: string, ownerId: string): Promise<boolean> {
  return (await ShareModel.deleteOne({ id, ownerId })).deletedCount > 0;
}

/** Account deletion (Art. 17 DSGVO). */
export async function deleteAllShares(ownerId: string): Promise<void> {
  await ShareModel.deleteMany({ ownerId });
}

/** For the Art. 15/20 data export. */
export async function exportShares(ownerId: string) {
  return ShareModel.find({ ownerId }).select('-_id -__v -ownerId').lean();
}
