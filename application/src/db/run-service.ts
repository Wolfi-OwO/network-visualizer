import { randomBytes } from 'node:crypto';
import { RunModel } from './models/run.model.js';
import { guestExpiry } from './models/guest-expiry.js';

export const BOARD_SIZE = 10;
const onBoard = { name: { $exists: true }, ms: { $exists: true }, hidden: { $ne: true } };

/** Starts the clock the first time; later calls change nothing. Returns where the clock stands. */
export async function startRun(ownerId: string, key: string) {
  await RunModel.updateOne(
    { ownerId, key },
    { $setOnInsert: { id: randomBytes(9).toString('base64url'), startedAt: Date.now(), expiresAt: expiry(ownerId) } },
    { upsert: true, setDefaultsOnInsert: false },
  );
  const run = (await RunModel.findOne({ ownerId, key }).lean())!;
  return { elapsedMs: Date.now() - run.startedAt, ms: run.ms ?? null };
}

const expiry = (ownerId: string) => (ownerId.startsWith('guest:') ? guestExpiry() : undefined);

/** Stops the clock on the first solve and reports how the run stands. */
export async function finishRun(ownerId: string, key: string) {
  const open = await RunModel.findOne({ ownerId, key, ms: { $exists: false } }).lean();
  // The filter repeats "not finished": two checks at once must not overwrite the first time.
  if (open) await RunModel.updateOne({ ownerId, key, ms: { $exists: false } }, { ms: Date.now() - open.startedAt });
  const run = await RunModel.findOne({ ownerId, key }).lean();
  if (!run || run.ms == null) return undefined;
  if (!run.name) {
    const named = await RunModel.findOne({ ownerId, name: { $exists: true } }).lean();
    if (named?.name) await RunModel.updateOne({ ownerId, key }, { name: named.name });
    run.name = named?.name;
  }
  const faster = await RunModel.countDocuments({ ...onBoard, key, ms: { $lt: run.ms } });
  return { ms: run.ms, first: !!open, name: run.name ?? null, rank: faster + 1 };
}

export async function setName(ownerId: string, name: string): Promise<void> {
  await RunModel.updateMany({ ownerId }, { name });
}

export async function removeName(ownerId: string): Promise<void> {
  await RunModel.updateMany({ ownerId }, { $unset: { name: 1 } });
}

export async function hideEntry(id: string): Promise<boolean> {
  const run = await RunModel.findOne({ id }).lean();
  if (!run) return false;
  // Every entry of that owner: the name was the problem, not one time.
  await RunModel.updateMany({ ownerId: run.ownerId }, { hidden: true });
  return true;
}

export async function leaderboard(keys: string[], viewer: string | undefined) {
  const tickets = await Promise.all(
    keys.map(async (key) => {
      const rows = await RunModel.find({ ...onBoard, key }).sort({ ms: 1 }).limit(BOARD_SIZE).lean();
      return { key, entries: rows.map((r) => ({ id: r.id, name: r.name!, ms: r.ms!, you: r.ownerId === viewer })) };
    }),
  );
  // Overall: more tickets solved first, then the lower total time.
  const overall = await RunModel.aggregate<{ _id: string; id: string; name: string; solved: number; ms: number }>([
    { $match: { ...onBoard, key: { $in: keys } } },
    { $group: { _id: '$ownerId', id: { $first: '$id' }, name: { $first: '$name' }, solved: { $sum: 1 }, ms: { $sum: '$ms' } } },
    { $sort: { solved: -1, ms: 1 } },
    { $limit: BOARD_SIZE },
  ]);
  // Owner ids never leave the server.
  return { tickets, overall: overall.map(({ _id, ...row }) => ({ ...row, you: _id === viewer })) };
}

/** Which tickets this caller has solved, and the name they show. */
export async function myRuns(ownerId: string) {
  const runs = await RunModel.find({ ownerId }).lean();
  return {
    name: runs.find((r) => r.name)?.name ?? null,
    solved: runs.filter((r) => r.ms != null).map((r) => ({ key: r.key, ms: r.ms! })),
  };
}

export async function deleteAllRuns(ownerId: string): Promise<void> {
  await RunModel.deleteMany({ ownerId });
}

/** For the Art. 15/20 data export. */
export async function exportRuns(ownerId: string) {
  return RunModel.find({ ownerId }).select('-_id key startedAt ms name').lean();
}
