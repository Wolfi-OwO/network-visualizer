import { Router } from 'express';
import * as handlers from '../handlers/share.handlers.js';
import { config } from '../config/index.js';
import { requireAuth, requireWrite } from '../middlewares/auth.js';
import { identifyGuest } from '../middlewares/guest.js';
import { createLimiter } from '../middlewares/rate-limit.js';
import { asyncHandler } from '../lib/errors.js';

const router = Router();
// Reading a link is public; making, listing and deleting them needs somebody to own them.
const owner = config.requireAuth ? [requireAuth, requireWrite] : [identifyGuest, requireWrite];

router.get('/', ...owner, asyncHandler(handlers.listShares));
router.post('/', ...owner, createLimiter, asyncHandler(handlers.createShare));
router.get('/:id', asyncHandler(handlers.getShare));
router.delete('/:id', ...owner, asyncHandler(handlers.deleteShare));

export default router;
