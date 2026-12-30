import { Router } from 'express';
import * as handlers from '../handlers/simulate.handlers.js';

export const simulateRouter = Router();
simulateRouter.post('/commands', handlers.createCommand);
simulateRouter.post('/traces', handlers.createSimulatedTrace);

export const challengesRouter = Router();
challengesRouter.get('/', handlers.getChallenges);
challengesRouter.get('/:key', handlers.getChallengeByKey);
challengesRouter.post('/:key/checks', handlers.createCheck);
