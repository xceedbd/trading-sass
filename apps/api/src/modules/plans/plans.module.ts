import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { PlansController } from './plans.controller.js';
import { registerPlansDocs } from './plans.docs.js';
import { PlansRepository } from './plans.repository.js';
import { buildPlansRoutes } from './plans.routes.js';
import { PlansService } from './plans.service.js';

/** Subscription plans: public list + admin create/edit/deactivate. */
export class PlansModule extends BaseModule {
  readonly name = 'plans';
  readonly basePath = '/plans';

  override register(container: DependencyContainer): void {
    container.registerSingleton(PlansRepository);
    container.registerSingleton(PlansService);
    container.registerSingleton(PlansController);
    registerPlansDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildPlansRoutes(container.resolve(PlansController), container.resolve(AuthGuard));
  }
}
