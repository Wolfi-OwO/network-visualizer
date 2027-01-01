// The calendar's clock. Which doors exist for a caller is decided here and nowhere else: outside the season the
// calendar does not exist, and a locked door is the same "not found" as a made-up key.

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Challenge } from '../db/challenges.js';
import { logger } from '../lib/logger.js';

export interface Door extends Challenge {
  day: number;
}

export const ADVENT_YEAR = 2027;

// The doors are the answers and this repository is public, so they are not in it: the server loads them from the
// file named by ADVENT_DOORS_FILE. Without that file there is no calendar, which is the safe way to fail.
async function loadDoors(file: string | undefined): Promise<Door[]> {
  if (!file) return [];
  try {
    return (await import(pathToFileURL(resolve(file)).href)).ADVENT_DOORS;
  } catch (error) {
    logger.warn(`Advent - no calendar, ${file} could not be loaded: ${(error as Error).message}`);
    return [];
  }
}

export const ADVENT_DOORS = await loadDoors(process.env.ADVENT_DOORS_FILE);

// One time zone for everybody (Vienna, no daylight saving change in December): a door opens at the same moment worldwide.
const FIRST = Date.parse(`${ADVENT_YEAR}-12-01T00:00:00+01:00`);
const END = Date.parse(`${ADVENT_YEAR}-12-25T00:00:00+01:00`);
const DAY = 86_400_000;

/**
 * ADVENT_NOW moves the gate so every door can be tried before December. It is honoured only when NODE_ENV says
 * development or test out loud; an unset NODE_ENV counts as production.
 */
export function adventNow(env: NodeJS.ProcessEnv = process.env): number {
  const pretend = env.ADVENT_NOW ? Date.parse(env.ADVENT_NOW) : NaN;
  const local = env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
  return local && !Number.isNaN(pretend) ? pretend : Date.now();
}

/** Today's door number from 1 to 24, or 0 while the calendar does not exist. */
export function adventDay(now = adventNow()): number {
  return ADVENT_DOORS.length && now >= FIRST && now < END ? Math.floor((now - FIRST) / DAY) + 1 : 0;
}

export const doorsWithState = (now = adventNow()): { door: Door; open: boolean }[] => {
  const today = adventDay(now);
  return ADVENT_DOORS.map((door) => ({ door, open: door.day <= today }));
};

export const openDoor = (key: string, now = adventNow()): Door | undefined =>
  doorsWithState(now).find(({ door, open }) => open && door.key === key)?.door;
