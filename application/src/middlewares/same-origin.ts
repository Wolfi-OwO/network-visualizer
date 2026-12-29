import type { Request, Response, NextFunction } from 'express';
import { isOriginAllowed } from '../config/index.js';
import { ForbiddenError } from '../lib/errors.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

function host(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null; // "null" from sandboxed frames and the like
  }
}

/**
 * Cross-site request forgery: the session and guest cookies are SameSite=Lax, which still lets a sibling subdomain
 * send them. Browsers name the sending page on every write, so a write from a page that is neither this host nor
 * allowed is refused. Requests without an Origin (command line, server to server) carry no ambient browser session.
 */
export function sameOrigin(req: Request, _res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (
    SAFE.has(req.method) ||
    !origin ||
    host(origin) === req.get('host') ||
    isOriginAllowed(origin)
  )
    return next();
  next(new ForbiddenError('Requests from another site are not accepted'));
}
