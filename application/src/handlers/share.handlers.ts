import type { Request, Response } from 'express';
import { ownerOf } from '../middlewares/auth.js';
import { BadRequestError, NotFoundError } from '../lib/errors.js';
import * as shares from '../db/share-service.js';
import { readTopology } from './simulate.handlers.js';

const DEFAULT_DAYS = 90;
const MAX_DAYS = 3650;
// Without an account only the guest cookie can delete a link, and that lapses after 90 days. A longer link would
// outlive every way of taking it back.
const GUEST_MAX_DAYS = 90;

/** A missing value takes the default; only an explicit null means "never". */
function readExpiry(value: unknown): number | null {
  if (value === undefined) return DEFAULT_DAYS;
  if (value === null) return null;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_DAYS) return value;
  throw new BadRequestError(`expiresInDays must be a whole number from 1 to ${MAX_DAYS}, or null`);
}

const links = (id: string) => ({ self: { href: `/api/shares/${id}` }, collection: { href: '/api/shares' } });

// POST /api/shares — publish a snapshot of the canvas under a short link.
export async function createShare(req: Request, res: Response): Promise<void> {
  const { nodes, edges } = readTopology(req.body);
  const body = req.body as { name?: unknown; difficulty?: unknown; expiresInDays?: unknown };
  const expiry = readExpiry(body.expiresInDays);
  if (!req.user && (expiry === null || expiry > GUEST_MAX_DAYS)) {
    throw new BadRequestError(`Without an account a link lasts at most ${GUEST_MAX_DAYS} days. Sign in for longer.`);
  }
  const share = await shares.createShare(ownerOf(req), {
    name: (typeof body.name === 'string' && body.name.trim().slice(0, 80)) || 'Shared network',
    difficulty: body.difficulty === 'realistic' ? 'realistic' : 'standard',
    nodes,
    edges,
  }, expiry);
  res.status(201).location(`/api/shares/${share.id}`).json({ ...share, _links: links(share.id) });
}

// GET /api/shares/:id — anyone who has the link; the id is the permission.
export async function getShare(req: Request, res: Response): Promise<void> {
  const share = await shares.openShare(String(req.params.id));
  if (!share) throw new NotFoundError('This link no longer exists');
  res.json({ ...share, _links: links(share.id) });
}

// GET /api/shares — the caller's own links.
export async function listShares(req: Request, res: Response): Promise<void> {
  const items = await shares.listShares(ownerOf(req));
  res.json({ items: items.map((s) => ({ ...s, _links: links(s.id) })), _links: { self: { href: '/api/shares' } } });
}

// DELETE /api/shares/:id — the owner takes a link back.
export async function deleteShare(req: Request, res: Response): Promise<void> {
  // Somebody else's link answers like a missing one.
  if (!(await shares.deleteShare(String(req.params.id), ownerOf(req)))) throw new NotFoundError('This link no longer exists');
  res.status(204).end();
}
