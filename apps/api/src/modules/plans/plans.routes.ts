import { ValidationPipe } from '@app/core';
import { planUpdateSchema, planUpsertSchema } from '@app/shared';
import { Router } from 'express';
import { AuthGuard } from '../auth/index.js';
import { planCodeParams, planIdParams, type PlansController } from './plans.controller.js';

export const buildPlansRoutes = (controller: PlansController, guard: AuthGuard): Router => {
  const router = Router();
  const admin = [guard.authenticate, AuthGuard.requireRole('ADMIN')];

  // Admin routes first, so `/admin` isn't read as a plan code.
  router.get('/admin', ...admin, controller.listAll);
  router.post(
    '/',
    ...admin,
    ValidationPipe.middleware({ body: planUpsertSchema }),
    controller.create,
  );
  router.patch(
    '/:id',
    ...admin,
    ValidationPipe.middleware({ params: planIdParams, body: planUpdateSchema }),
    controller.update,
  );
  router.delete(
    '/:id',
    ...admin,
    ValidationPipe.middleware({ params: planIdParams }),
    controller.deactivate,
  );

  router.get('/', controller.list);
  router.get('/:code', ValidationPipe.middleware({ params: planCodeParams }), controller.byCode);
  return router;
};
