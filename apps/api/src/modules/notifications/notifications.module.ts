import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { NotificationsController } from './notifications.controller.js';
import { registerNotificationsDocs } from './notifications.docs.js';
import { NotificationsRepository } from './notifications.repository.js';
import { buildNotificationsRoutes } from './notifications.routes.js';
import { NotificationsService } from './notifications.service.js';

/** Alert preferences, Telegram deep-link linking + webhook, browser push subscriptions (F-031). */
export class NotificationsModule extends BaseModule {
  readonly name = 'notifications';
  readonly basePath = '/notifications';

  override register(container: DependencyContainer): void {
    container.registerSingleton(NotificationsRepository);
    container.registerSingleton(NotificationsService);
    container.registerSingleton(NotificationsController);
    registerNotificationsDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildNotificationsRoutes(
      container.resolve(NotificationsController),
      container.resolve(AuthGuard),
    );
  }
}
