import { ValidationPipe } from '@app/core';
import { symbolCreateSchema, symbolMapUpsertSchema, symbolUpdateSchema } from '@app/shared';
import { Router } from 'express';
import { AuthGuard } from '../auth/index.js';
import { symbolIdParams, symbolMapParams, type SymbolsController } from './symbols.controller.js';

export const buildSymbolsRoutes = (controller: SymbolsController, guard: AuthGuard): Router => {
  const router = Router();
  const admin = [guard.authenticate, AuthGuard.requireRole('ADMIN')];
  const id = ValidationPipe.middleware({ params: symbolIdParams });

  router.get('/', controller.list);
  router.get('/admin', ...admin, controller.listAll);
  router.post(
    '/',
    ...admin,
    ValidationPipe.middleware({ body: symbolCreateSchema }),
    controller.create,
  );
  router.patch(
    '/:id',
    ...admin,
    ValidationPipe.middleware({ params: symbolIdParams, body: symbolUpdateSchema }),
    controller.update,
  );
  router.delete('/:id', ...admin, id, controller.deactivate);
  router.get('/:id/maps', ...admin, id, controller.maps);
  router.put(
    '/:id/maps',
    ...admin,
    ValidationPipe.middleware({ params: symbolIdParams, body: symbolMapUpsertSchema }),
    controller.upsertMap,
  );
  router.delete(
    '/:id/maps/:mapId',
    ...admin,
    ValidationPipe.middleware({ params: symbolMapParams }),
    controller.removeMap,
  );
  return router;
};
