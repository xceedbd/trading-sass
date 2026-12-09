import { ValidationPipe } from '@app/core';
import { idParamSchema, signalListQuerySchema } from '@app/shared';
import { Router } from 'express';
import type { AuthGuard } from '../auth/index.js';
import type { SignalsController } from './signals.controller.js';

/** Every signal route needs a signed-in user; the service limits what they see. */
export const buildSignalsRoutes = (controller: SignalsController, guard: AuthGuard): Router => {
  const router = Router();
  router.use(guard.authenticate);
  router.get('/', ValidationPipe.middleware({ query: signalListQuerySchema }), controller.list);
  router.get('/stats', controller.stats);
  router.get('/:id', ValidationPipe.middleware({ params: idParamSchema }), controller.get);
  router.get(
    '/:id/candles',
    ValidationPipe.middleware({ params: idParamSchema }),
    controller.candles,
  );
  return router;
};
