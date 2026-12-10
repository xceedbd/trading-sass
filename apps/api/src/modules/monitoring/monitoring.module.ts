import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { MonitoringController } from './monitoring.controller.js';
import { registerMonitoringDocs } from './monitoring.docs.js';
import { MonitoringRepository } from './monitoring.repository.js';
import { buildMonitoringRoutes } from './monitoring.routes.js';
import { MonitoringService } from './monitoring.service.js';

/** System health and metrics (F-043). */
export class MonitoringModule extends BaseModule {
  readonly name = 'monitoring';
  readonly basePath = '/monitoring';

  override register(container: DependencyContainer): void {
    container.registerSingleton(MonitoringRepository);
    container.registerSingleton(MonitoringService);
    container.registerSingleton(MonitoringController);
    registerMonitoringDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildMonitoringRoutes(
      container.resolve(MonitoringController),
      container.resolve(AuthGuard),
    );
  }
}
