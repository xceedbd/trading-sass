import { ValidationPipe } from '@app/core';
import { userSymbolsUpdateSchema } from '@app/shared';
import { Router } from 'express';
import type { AuthGuard } from '../auth/index.js';
import type { UserSymbolsController } from './user-symbols.controller.js';

export const buildUserSymbolsRoutes = (
  controller: UserSymbolsController,
  guard: AuthGuard,
): Router => {
  const router = Router();
  router.get('/', guard.authenticate, controller.mine);
  router.put(
    '/',
    guard.authenticate,
    ValidationPipe.middleware({ body: userSymbolsUpdateSchema }),
    controller.replace,
  );
  return router;
};
