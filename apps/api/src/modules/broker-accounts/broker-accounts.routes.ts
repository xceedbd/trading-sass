import { ValidationPipe } from '@app/core';
import { autoTradingUpdateSchema, connectBrokerAccountSchema, idParamSchema } from '@app/shared';
import { Router, type RequestHandler } from 'express';
import type { AuthGuard } from '../auth/index.js';
import type { BrokerAccountsController } from './broker-accounts.controller.js';

/**
 * The signed-in customer's own broker accounts. `limiter` (the credential
 * limit) guards the routes that take a broker password or a 2FA code.
 */
export const buildBrokerAccountsRoutes = (
  controller: BrokerAccountsController,
  guard: AuthGuard,
  limiter: RequestHandler,
): Router => {
  const router = Router();
  router.use(guard.authenticate);
  router.get('/', controller.list);
  router.post(
    '/',
    limiter,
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
    limiter,
    ValidationPipe.middleware({ params: idParamSchema, body: autoTradingUpdateSchema }),
    controller.setAutoTrading,
  );
  router.delete('/:id', ValidationPipe.middleware({ params: idParamSchema }), controller.remove);
  return router;
};
