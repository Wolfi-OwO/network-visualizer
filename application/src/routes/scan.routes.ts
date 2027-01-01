import { Router } from 'express';
import { asyncHandler } from '../lib/errors.js';
import * as handlers from '../handlers/scan.handlers.js';

const router = Router();

router.get('/:id', handlers.wait);
router.post('/:id', asyncHandler(handlers.deliver));

export default router;
