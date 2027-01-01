import { Router } from 'express';
import * as handlers from '../handlers/advent.handlers.js';
import { config } from '../config/index.js';
import { requireAuth } from '../middlewares/auth.js';
import { identifyGuest } from '../middlewares/guest.js';
import { asyncHandler } from '../lib/errors.js';

const router = Router();
router.get('/', config.requireAuth ? requireAuth : identifyGuest, asyncHandler(handlers.getCalendar));

export default router;
