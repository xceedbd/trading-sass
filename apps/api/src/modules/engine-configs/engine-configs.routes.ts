import { ValidationPipe } from '@app/core';
import {
  engineConfigCreateSchema,
  engineConfigListQuerySchema,
  engineStyleParamSchema,
  idParamSchema,
} from '@app/shared';
import { Router } from 'express';
import { AuthGuard } from '../auth/index.js';
import type { EngineConfigsController } from './engine-configs.controller.js';

/** Every engine config route is admin-only. */
export const buildEngineConfigsRoutes = (
  controller: EngineConfigsController,
  guard: AuthGuard,
): Router => {
  const router = Router();
  router.use(guard.authenticate, AuthGuard.requireRole('ADMIN'));
  router.get(
    '/',
    ValidationPipe.middleware({ query: engineConfigListQuerySchema }),
    controller.list,
  );
  router.get(
    '/defaults/:style',
    ValidationPipe.middleware({ params: engineStyleParamSchema }),
    controller.defaults,
  );
  router.get('/:id', ValidationPipe.middleware({ params: idParamSchema }), controller.get);
  router.post(
    '/',
    ValidationPipe.middleware({ body: engineConfigCreateSchema }),
    controller.create,
  );
  router.post(
    '/:id/activate',
    ValidationPipe.middleware({ params: idParamSchema }),
    controller.activate,
  );
  return router;
};
