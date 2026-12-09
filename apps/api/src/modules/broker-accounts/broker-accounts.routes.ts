import { ValidationPipe } from '@app/core';
import { autoTradingUpdateSchema, connectBrokerAccountSchema, idParamSchema } from '@app/shared';
import { Router } from 'express';
import type { AuthGuard } from '../auth/index.js';
import type { BrokerAccountsController } from './broker-accounts.controller.js';

/** The signed-in customer's own broker accounts. */
export const buildBrokerAccountsRoutes = (
  controller: BrokerAccountsController,
  guard: AuthGuard,
): Router => {
  const router = Router();
  router.use(guard.authenticate);
  router.get('/', controller.list);
  router.post(
    '/',
    ValidationPipe.middleware({ body: connectBrokerAccountSchema }),
    controller.connect,
  );
  router.post(
    '/:id/refresh',
    ValidationPipe.middleware({ params: idParamSchema }),
    controller.refresh,
  );
  router.put(
    '/:id/auto-trading',
    ValidationPipe.middleware({ params: idParamSchema, body: autoTradingUpdateSchema }),
    controller.setAutoTrading,
  );
  router.delete('/:id', ValidationPipe.middleware({ params: idParamSchema }), controller.remove);
  return router;
};
