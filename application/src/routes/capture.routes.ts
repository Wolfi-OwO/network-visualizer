import { requireWrite } from '../middlewares/auth.js';
import { Router } from 'express';
import * as handlers from '../handlers/capture.handlers.js';

const router = Router();

router.get('/', handlers.getCapture);
router.patch('/', requireWrite, handlers.updateCapture);

export default router;
