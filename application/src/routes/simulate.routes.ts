import { Router } from 'express';
import * as handlers from '../handlers/simulate.handlers.js';
import { config } from '../config/index.js';
import { requireAuth } from '../middlewares/auth.js';
import { identifyGuest } from '../middlewares/guest.js';
import { createLimiter } from '../middlewares/rate-limit.js';
import { asyncHandler } from '../lib/errors.js';

export const simulateRouter = Router();
simulateRouter.post('/commands', handlers.createCommand);
simulateRouter.post('/pages', handlers.createPage);
simulateRouter.post('/traces', handlers.createSimulatedTrace);

export const challengesRouter = Router();
challengesRouter.get('/', handlers.getChallenges);
// Timing needs to know who is asking.
const owner = config.requireAuth ? requireAuth : identifyGuest;
challengesRouter.post('/:key/runs', owner, createLimiter, asyncHandler(handlers.createRun));
challengesRouter.post('/:key/checks', owner, asyncHandler(handlers.createCheck));
