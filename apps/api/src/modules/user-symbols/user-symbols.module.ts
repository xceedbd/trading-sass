import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { UserSymbolsController } from './user-symbols.controller.js';
import { registerUserSymbolsDocs } from './user-symbols.docs.js';
import { UserSymbolsRepository } from './user-symbols.repository.js';
import { buildUserSymbolsRoutes } from './user-symbols.routes.js';
import { UserSymbolsService } from './user-symbols.service.js';

/** Customer symbol selection with plan limits (F-030). */
export class UserSymbolsModule extends BaseModule {
  readonly name = 'user-symbols';
  readonly basePath = '/me/symbols';

  override register(container: DependencyContainer): void {
    container.registerSingleton(UserSymbolsRepository);
    container.registerSingleton(UserSymbolsService);
    container.registerSingleton(UserSymbolsController);
    registerUserSymbolsDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildUserSymbolsRoutes(
      container.resolve(UserSymbolsController),
      container.resolve(AuthGuard),
    );
  }
}
