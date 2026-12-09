import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { ConsentRepository } from './consent.repository.js';
import { ConsentsController } from './consents.controller.js';
import { registerConsentsDocs } from './consents.docs.js';
import { buildConsentsRoutes } from './consents.routes.js';
import { ConsentsService } from './consents.service.js';
import { EligibilityService } from './eligibility.service.js';

/** Legal consents (versioned) and the subscription eligibility check (FR-4). */
export class ConsentsModule extends BaseModule {
  readonly name = 'consents';
  readonly basePath = '/consents';

  override register(container: DependencyContainer): void {
    container.registerSingleton(ConsentRepository);
    container.registerSingleton(ConsentsService);
    container.registerSingleton(EligibilityService);
    container.registerSingleton(ConsentsController);
    registerConsentsDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildConsentsRoutes(container.resolve(ConsentsController), container.resolve(AuthGuard));
  }
}
