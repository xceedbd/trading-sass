import { ValidationPipe } from '@app/core';
import { backtestCreateSchema, backtestListQuerySchema, idParamSchema } from '@app/shared';
import { Router } from 'express';
import { AuthGuard } from '../auth/index.js';
import type { BacktestsController } from './backtests.controller.js';

/** Every backtest route is admin-only. */
export const buildBacktestsRoutes = (controller: BacktestsController, guard: AuthGuard): Router => {
  const router = Router();
  router.use(guard.authenticate, AuthGuard.requireRole('ADMIN'));
  router.post('/', ValidationPipe.middleware({ body: backtestCreateSchema }), controller.create);
  router.get('/', ValidationPipe.middleware({ query: backtestListQuerySchema }), controller.list);
  router.get('/:id', ValidationPipe.middleware({ params: idParamSchema }), controller.get);
  router.get(
    '/:id/trades',
    ValidationPipe.middleware({ params: idParamSchema }),
    controller.trades,
  );
  return router;
};
