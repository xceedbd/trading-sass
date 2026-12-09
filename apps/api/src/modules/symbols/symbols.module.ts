import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { SymbolsController } from './symbols.controller.js';
import { registerSymbolsDocs } from './symbols.docs.js';
import { SymbolMapsRepository, SymbolsRepository } from './symbols.repository.js';
import { buildSymbolsRoutes } from './symbols.routes.js';
import { SymbolsService } from './symbols.service.js';

/** Platform symbol list + per-broker symbol names (FR-15). */
export class SymbolsModule extends BaseModule {
  readonly name = 'symbols';
  readonly basePath = '/symbols';

  override register(container: DependencyContainer): void {
    container.registerSingleton(SymbolsRepository);
    container.registerSingleton(SymbolMapsRepository);
    container.registerSingleton(SymbolsService);
    container.registerSingleton(SymbolsController);
    registerSymbolsDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildSymbolsRoutes(container.resolve(SymbolsController), container.resolve(AuthGuard));
  }
}
