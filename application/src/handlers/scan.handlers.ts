import { Request, Response } from 'express';
import * as mailbox from '../services/scan-mailbox.js';
import { BadRequestError, NotFoundError, PayloadTooLargeError, ServiceUnavailableError } from '../lib/errors.js';

const MAX_LENGTH = 400_000; // 500 devices take about 30,000

function boxId(req: Request): string {
  const id = String(req.params.id);
  if (!/^[0-9a-f]{32}$/.test(id)) throw new BadRequestError('Invalid scan id');
  return id;
}

// GET /api/scans/:id — a tab waits for its scan. 204 after a while without one: ask again.
export function wait(req: Request, res: Response): void {
  res.set('Cache-Control', 'no-store');
  const stop = mailbox.wait(
    boxId(req),
    (data) =>
      new Promise((resolve) => {
        clearTimeout(timer);
        if (res.destroyed) return resolve(false);
        res.once('finish', () => resolve(true));
        res.once('close', () => resolve(false)); // after "finish" this changes nothing
        res.json({ data });
      }),
  );
  if (!stop) throw new ServiceUnavailableError('Too many tabs are waiting for a scan');
  const timer = setTimeout(() => {
    stop(true);
    res.status(204).end();
  }, mailbox.WAIT_MS);
  res.once('close', () => {
    clearTimeout(timer);
    stop(false);
  });
}

// POST /api/scans/:id — the scanner hands over its encrypted result. 404: no tab waits for it.
export async function deliver(req: Request, res: Response): Promise<void> {
  const id = boxId(req);
  const data: unknown = req.body?.data;
  if (typeof data !== 'string' || !/^[\w-]+$/.test(data)) throw new BadRequestError('data is required');
  if (data.length > MAX_LENGTH) throw new PayloadTooLargeError('The scan is too large');
  if (!(await mailbox.deliver(id, data))) throw new NotFoundError('No tab is waiting for this scan');
  res.json({ delivered: true });
}
