import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { SignalsController } from './signals.controller.js';
import { registerSignalsDocs } from './signals.docs.js';
import { SignalsRepository } from './signals.repository.js';
import { buildSignalsRoutes } from './signals.routes.js';
import { SignalsService } from './signals.service.js';

/** Signals list, detail, chart candles and stats for entitled users (F-033). */
export class SignalsModule extends BaseModule {
  readonly name = 'signals';
  readonly basePath = '/signals';

  override register(container: DependencyContainer): void {
    container.registerSingleton(SignalsRepository);
    container.registerSingleton(SignalsService);
    container.registerSingleton(SignalsController);
    registerSignalsDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildSignalsRoutes(container.resolve(SignalsController), container.resolve(AuthGuard));
  }
}
