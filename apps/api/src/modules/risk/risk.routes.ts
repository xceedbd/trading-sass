import { ValidationPipe } from '@app/core';
import { killSwitchUpdateSchema, riskSettingsSchema } from '@app/shared';
import { Router } from 'express';
import { AuthGuard } from '../auth/index.js';
import type { RiskController } from './risk.controller.js';

export const buildRiskRoutes = (controller: RiskController, guard: AuthGuard): Router => {
  const router = Router();
  router.use(guard.authenticate);
  router.get('/', controller.overview);
  router.put(
    '/settings',
    ValidationPipe.middleware({ body: riskSettingsSchema }),
    controller.saveSettings,
  );
  const admin = AuthGuard.requireRole('ADMIN');
  router.get('/kill-switch', admin, controller.killSwitch);
  router.put(
    '/kill-switch',
    admin,
    ValidationPipe.middleware({ body: killSwitchUpdateSchema }),
    controller.setKillSwitch,
  );
  return router;
};
