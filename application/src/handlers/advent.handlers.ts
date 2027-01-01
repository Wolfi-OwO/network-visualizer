import type { Request, Response } from 'express';
import { NotFoundError } from '../lib/errors.js';
import * as runs from '../db/run-service.js';
import { adventDay, adventNow, doorsWithState } from '../services/advent-service.js';
import { cardOf } from '../services/challenge-service.js';

// GET /api/advent — every door, but nothing about a locked one except its number.
export async function getCalendar(req: Request, res: Response): Promise<void> {
  res.set('Cache-Control', 'no-store');
  const now = adventNow();
  const today = adventDay(now);
  if (!today) throw new NotFoundError('Not found');
  const viewer = req.user?.id ?? req.guest?.ownerId;
  const doors = doorsWithState(now);
  const board = await runs.leaderboard(doors.filter((d) => d.open).map((d) => d.door.key), viewer);
  const solved = new Map((viewer ? (await runs.myRuns(viewer)).solved : []).map((r) => [r.key, r.ms]));
  res.json({
    today,
    doors: doors.map(({ door, open }) =>
      open
        ? {
            day: door.day,
            open,
            ...cardOf(door),
            solvedMs: solved.get(door.key) ?? null,
            entries: board.tickets.find((t) => t.key === door.key)!.entries,
          }
        : { day: door.day, open },
    ),
  });
}
