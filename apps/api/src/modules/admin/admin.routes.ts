import { ValidationPipe } from '@app/core';
import {
  adminUserListQuerySchema,
  adminUserStatusSchema,
  failedJobsQuerySchema,
  idParamSchema,
} from '@app/shared';
import { Router } from 'express';
import { AuthGuard } from '../auth/index.js';
import { queueParamSchema, type AdminController } from './admin.controller.js';

/**
 * Admin-only. Guards sit on each route (not `router.use`) because this router
 * shares the `/admin` prefix with other modules (e.g. `/admin/backtests`).
 */
export const buildAdminRoutes = (controller: AdminController, guard: AuthGuard): Router => {
  const router = Router();
  const admin = [guard.authenticate, AuthGuard.requireRole('ADMIN')];
  router.get('/overview', ...admin, controller.overview);
  router.get(
    '/users',
    ...admin,
    ValidationPipe.middleware({ query: adminUserListQuerySchema }),
    controller.users,
  );
  router.get(
    '/users/:id',
    ...admin,
    ValidationPipe.middleware({ params: idParamSchema }),
    controller.user,
  );
  router.put(
    '/users/:id/status',
    ...admin,
    ValidationPipe.middleware({ params: idParamSchema, body: adminUserStatusSchema }),
    controller.setStatus,
  );
  router.get(
    '/queues/:queue/failed',
    ...admin,
    ValidationPipe.middleware({ params: queueParamSchema, query: failedJobsQuerySchema }),
    controller.failedJobs,
  );
  return router;
};
