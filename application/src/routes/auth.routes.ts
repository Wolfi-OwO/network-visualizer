import { Router } from 'express';
import * as handlers from '../handlers/auth.handlers.js';
import { asyncHandler } from '../lib/errors.js';
import { refuseInTestMode } from '../middlewares/auth.js';
import { apiLimiter } from '../middlewares/rate-limit.js';
import { identifyGuest } from '../middlewares/guest.js';

const router = Router();

router.get('/providers', handlers.providers);
router.get('/me', apiLimiter, identifyGuest, asyncHandler(handlers.me));
router.post('/logout', handlers.logout);
router.post('/dev-login', refuseInTestMode, asyncHandler(handlers.devLogin));

router.get('/google', refuseInTestMode, handlers.googleStart);
router.get('/google/callback', asyncHandler(handlers.googleCallback));
router.get('/microsoft', refuseInTestMode, handlers.microsoftStart);
router.get('/microsoft/callback', asyncHandler(handlers.microsoftCallback));

export default router;
