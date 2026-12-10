import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { EngineConfigsController } from './engine-configs.controller.js';
import { registerEngineConfigsDocs } from './engine-configs.docs.js';
import { EngineConfigsRepository } from './engine-configs.repository.js';
import { buildEngineConfigsRoutes } from './engine-configs.routes.js';
import { EngineConfigsService } from './engine-configs.service.js';

/** Versioned engine parameters (F-041; DETECTION_RULES). */
export class EngineConfigsModule extends BaseModule {
  readonly name = 'engine-configs';
  readonly basePath = '/admin/engine-configs';

  override register(container: DependencyContainer): void {
    container.registerSingleton(EngineConfigsRepository);
    container.registerSingleton(EngineConfigsService);
    container.registerSingleton(EngineConfigsController);
    registerEngineConfigsDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildEngineConfigsRoutes(
      container.resolve(EngineConfigsController),
      container.resolve(AuthGuard),
    );
  }
}
