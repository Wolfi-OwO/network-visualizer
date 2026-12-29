import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { verifySession, SESSION_COOKIE } from '../lib/jwt.js';
import { UnauthorizedError, ForbiddenError } from '../lib/errors.js';
import { config } from '../config/index.js';
import { findOrCreateUser } from '../services/auth-service.js';
import { UserModel } from '../db/models/user.model.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      /** Set by identifyGuest for callers without an account. */
      guest?: { ownerId: string; returning: boolean };
    }
  }
}

function bearer(req: Request): string | undefined {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : undefined;
}

/** The one account test mode runs as; created on first use, with the admin role so every page can be tried. */
let testUser: Promise<AuthUser> | undefined;
function testModeUser(): Promise<AuthUser> {
  testUser ??= findOrCreateUser({
    provider: 'local',
    providerId: 'test-mode-user',
    email: 'test-user@test-mode.invalid',
    name: 'Test user',
  }).then(async (u) => {
    // Stored as admin too, so /auth/me and the pages that read the stored role agree with what the API allows.
    if (u.role !== 'admin') await UserModel.updateOne({ id: u.id }, { role: 'admin' });
    return { id: u.id, email: u.email, name: u.name, role: 'admin' };
  });
  // A failed lookup must not be remembered for the life of the process.
  testUser.catch(() => {
    testUser = undefined;
  });
  return testUser;
}

/** Test mode has no accounts to sign into: the routes that would open one answer 403. */
export function refuseInTestMode(_req: Request, _res: Response, next: NextFunction): void {
  next(config.testMode ? new ForbiddenError('Sign-in is switched off in test mode.') : undefined);
}

/** Populate req.user from the session cookie / bearer token (if present). */
export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  if (config.testMode) {
    // Whatever the caller sent, in test mode they are the test user.
    testModeUser().then((user) => {
      req.user = user;
      next();
    }, next);
    return;
  }
  const token = (req.cookies?.[SESSION_COOKIE] as string | undefined) ?? bearer(req);
  const payload = token ? verifySession(token) : null;
  if (!payload) return next();
  // The token only says who signed in. Role and existence come from the database, so a demotion or a deleted
  // account takes effect at once and not when the token runs out a week later.
  UserModel.findOne({ id: payload.sub })
    .lean()
    .then((user) => {
      if (user) req.user = { id: user.id, email: user.email, name: user.name, role: user.role };
      next();
    }, next);
}

/** Require an authenticated user. */
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) throw new UnauthorizedError('Authentication required');
  next();
}

/** Require one of the given roles. */
export function requireRole(...roles: string[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) throw new UnauthorizedError('Authentication required');
    if (!roles.includes(req.user.role)) throw new ForbiddenError('Insufficient role');
    next();
  };
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Block mutating requests for signed-in viewers (anonymous local users may write). */
export function requireWrite(req: Request, _res: Response, next: NextFunction): void {
  if (MUTATING.has(req.method) && req.user && req.user.role === 'viewer') {
    throw new ForbiddenError('Viewers cannot modify data');
  }
  next();
}

/** The data owner for this request: the user id when signed in, else this guest. Never a shared fallback. */
export function ownerOf(req: Request): string {
  const owner = req.user?.id ?? req.guest?.ownerId;
  if (!owner) throw new UnauthorizedError('Authentication required');
  return owner;
}

/** Whether this caller can come back for data created on their behalf: signed in, or a guest who sent a cookie. */
export function canReturn(req: Request): boolean {
  return Boolean(req.user) || Boolean(req.guest?.returning);
}
