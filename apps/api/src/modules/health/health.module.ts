import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { HealthController } from './health.controller.js';
import { registerHealthDocs } from './health.docs.js';
import { buildHealthRoutes } from './health.routes.js';
import { HealthService } from './health.service.js';

/** Readiness/liveness endpoints. No repository: it only pings dependencies. */
export class HealthModule extends BaseModule {
  readonly name = 'health';
  readonly basePath = '/health';

  override register(container: DependencyContainer): void {
    container.registerSingleton(HealthService);
    container.registerSingleton(HealthController);
    registerHealthDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildHealthRoutes(container.resolve(HealthController));
  }
}
