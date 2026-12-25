import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { config } from '../config/index.js';
import { renewGuestData } from '../db/network-service.js';

/**
 * A visitor without an account is still somebody: a random token in an httpOnly cookie, one per browser. Until now every
 * anonymous caller shared the owner 'local', so anyone could read, change and delete anyone else's networks.
 */
export const GUEST_COOKIE = 'netviz_guest';

// 32 random bytes in base64url. Anything else is treated as no cookie at all.
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The stored owner id. Hashed, so reading the database (or a backup) hands out nobody's cookie. */
export function guestOwner(token: string): string {
  return `guest:${createHash('sha256').update(token).digest('hex')}`;
}

/** Give an anonymous caller their identity, and push its lifetime (and that of their data) out again. */
export function identifyGuest(req: Request, res: Response, next: NextFunction): void {
  if (req.user || config.requireAuth) return next();
  const sent = req.cookies?.[GUEST_COOKIE] as unknown;
  const returning = typeof sent === 'string' && TOKEN.test(sent);
  const token = returning ? sent : randomBytes(32).toString('base64url');
  req.guest = { ownerId: guestOwner(token), returning };
  res.cookie(GUEST_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    maxAge: config.guestRetentionDays * 24 * 60 * 60 * 1000,
    path: '/',
  });
  if (!returning) return next();
  renewGuestData(req.guest.ownerId).then(() => next(), next);
}
