import { Router } from 'express';
import { AuthGuard } from '../auth/index.js';
import type { MonitoringController } from './monitoring.controller.js';

/** `/status` for admins; `/metrics` for Prometheus with its own bearer token. */
export const buildMonitoringRoutes = (
  controller: MonitoringController,
  guard: AuthGuard,
): Router => {
  const router = Router();
  router.get('/status', guard.authenticate, AuthGuard.requireRole('ADMIN'), controller.status);
  router.get('/metrics', controller.metrics);
  return router;
};
