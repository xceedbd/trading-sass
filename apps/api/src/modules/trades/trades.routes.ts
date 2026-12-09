import { ValidationPipe } from '@app/core';
import {
  idParamSchema,
  manualTradeSchema,
  tradeListQuerySchema,
  tradePreviewQuerySchema,
} from '@app/shared';
import { Router } from 'express';
import type { AuthGuard } from '../auth/index.js';
import type { TradesController } from './trades.controller.js';

export const buildTradesRoutes = (controller: TradesController, guard: AuthGuard): Router => {
  const router = Router();
  router.use(guard.authenticate);
  router.get(
    '/preview',
    ValidationPipe.middleware({ query: tradePreviewQuerySchema }),
    controller.preview,
  );
  router.get('/', ValidationPipe.middleware({ query: tradeListQuerySchema }), controller.list);
  router.post('/', ValidationPipe.middleware({ body: manualTradeSchema }), controller.place);
  router.get('/:id', ValidationPipe.middleware({ params: idParamSchema }), controller.get);
  return router;
};
