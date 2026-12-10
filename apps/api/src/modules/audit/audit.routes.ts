import { ValidationPipe } from '@app/core';
import { auditLogQuerySchema } from '@app/shared';
import { Router } from 'express';
import { AuthGuard } from '../auth/index.js';
import type { AuditController } from './audit.controller.js';

/** The audit trail is admin-only and read-only. */
export const buildAuditRoutes = (controller: AuditController, guard: AuthGuard): Router => {
  const router = Router();
  router.use(guard.authenticate, AuthGuard.requireRole('ADMIN'));
  router.get('/', ValidationPipe.middleware({ query: auditLogQuerySchema }), controller.list);
  return router;
};
