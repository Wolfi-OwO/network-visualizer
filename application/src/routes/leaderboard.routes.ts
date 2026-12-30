import { Router } from 'express';
import * as handlers from '../handlers/leaderboard.handlers.js';
import { config } from '../config/index.js';
import { requireAuth, requireRole } from '../middlewares/auth.js';
import { identifyGuest } from '../middlewares/guest.js';
import { createLimiter } from '../middlewares/rate-limit.js';
import { asyncHandler } from '../lib/errors.js';

const router = Router();
// Not requireWrite: a viewer may not change networks, but may still be on the board.
const owner = config.requireAuth ? requireAuth : identifyGuest;

router.get('/', owner, asyncHandler(handlers.getLeaderboard));
router.put('/name', owner, createLimiter, asyncHandler(handlers.putName));
router.delete('/name', owner, asyncHandler(handlers.deleteName));
router.delete('/entries/:id', requireRole('admin'), asyncHandler(handlers.deleteEntry));

export default router;
