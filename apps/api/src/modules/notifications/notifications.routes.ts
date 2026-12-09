import { ValidationPipe } from '@app/core';
import {
  notificationPreferencesSchema,
  pushSubscriptionSchema,
  pushUnsubscribeSchema,
} from '@app/shared';
import { Router } from 'express';
import type { AuthGuard } from '../auth/index.js';
import type { NotificationsController } from './notifications.controller.js';

export const buildNotificationsRoutes = (
  controller: NotificationsController,
  guard: AuthGuard,
): Router => {
  const router = Router();
  router.post('/telegram/webhook', controller.telegramWebhook);
  router.use(guard.authenticate);
  router.get('/', controller.list);
  router.get('/settings', controller.settings);
  router.put(
    '/preferences',
    ValidationPipe.middleware({ body: notificationPreferencesSchema }),
    controller.savePreferences,
  );
  router.post('/telegram/link', controller.telegramLink);
  router.delete('/telegram', controller.unlinkTelegram);
  router.post(
    '/push/subscriptions',
    ValidationPipe.middleware({ body: pushSubscriptionSchema }),
    controller.subscribePush,
  );
  router.delete(
    '/push/subscriptions',
    ValidationPipe.middleware({ body: pushUnsubscribeSchema }),
    controller.unsubscribePush,
  );
  return router;
};
