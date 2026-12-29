import { rateLimit } from 'express-rate-limit';
import { config } from '../config/index.js';

// Rate limiting only applies in production (avoids tripping during tests/dev,
// which fire many requests quickly).
const skip = () => config.nodeEnv !== 'production';

/** General API limiter. Per client address and 15 minutes; API_RATE_LIMIT raises it for a load test. */
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.apiRateLimit,
  standardHeaders: true,
  legacyHeaders: false,
  skip,
});

/**
 * Stricter limiter for auth endpoints (slows brute-force / credential stuffing). `/me` is left out: it takes no
 * credentials, every page load calls it, and it hands out the guest cookie. At 50 calls, one school or office behind a
 * single address would have lost it. It runs under the general limit instead.
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 50,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => skip() || req.path === '/me',
});

/** Creating stored data. A cookieless caller is a new owner each time, so the per-owner quota alone does not bound it. */
export const createLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.createRateLimit,
  standardHeaders: true,
  legacyHeaders: false,
  skip,
});
