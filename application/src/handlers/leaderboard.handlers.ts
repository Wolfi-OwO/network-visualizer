import type { Request, Response } from 'express';
import { ownerOf } from '../middlewares/auth.js';
import { NotFoundError } from '../lib/errors.js';
import { readDisplayName } from '../lib/display-name.js';
import * as runs from '../db/run-service.js';
import { listChallenges } from '../services/challenge-service.js';

// GET /api/leaderboard — the fastest first repairs, per ticket and overall.
export async function getLeaderboard(req: Request, res: Response): Promise<void> {
  const viewer = req.user?.id ?? req.guest?.ownerId;
  const keys = listChallenges().map((c) => c.key);
  const board = await runs.leaderboard(keys, viewer);
  const me = viewer ? await runs.myRuns(viewer) : { name: null, solved: [] };
  // Advent doors have their own board: their runs do not count among the tickets.
  res.json({ ...board, me: { ...me, solved: me.solved.filter((s) => keys.includes(s.key)) } });
}

// PUT /api/leaderboard/name — show my times under this name.
export async function putName(req: Request, res: Response): Promise<void> {
  const name = readDisplayName((req.body as { name?: unknown }).name);
  await runs.setName(ownerOf(req), name);
  res.json({ name });
}

// DELETE /api/leaderboard/name — take me off the board.
export async function deleteName(req: Request, res: Response): Promise<void> {
  await runs.removeName(ownerOf(req));
  res.status(204).end();
}

// DELETE /api/leaderboard/entries/:id — an admin removes somebody's name and times.
export async function deleteEntry(req: Request, res: Response): Promise<void> {
  if (!(await runs.hideEntry(String(req.params.id)))) throw new NotFoundError('Entry not found');
  res.status(204).end();
}
