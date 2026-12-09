import { ValidationPipe } from '@app/core';
import { acceptConsentSchema } from '@app/shared';
import { Router } from 'express';
import type { AuthGuard } from '../auth/index.js';
import type { ConsentsController } from './consents.controller.js';

export const buildConsentsRoutes = (controller: ConsentsController, guard: AuthGuard): Router => {
  const router = Router();
  router.get('/documents', controller.documents);
  router.get('/me', guard.authenticate, controller.mine);
  router.post(
    '/',
    guard.authenticate,
    ValidationPipe.middleware({ body: acceptConsentSchema }),
    controller.accept,
  );
  router.get('/eligibility', guard.authenticate, controller.eligible);
  return router;
};
