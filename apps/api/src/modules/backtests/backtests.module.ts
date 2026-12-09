import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { BacktestsController } from './backtests.controller.js';
import { registerBacktestsDocs } from './backtests.docs.js';
import { BacktestsRepository } from './backtests.repository.js';
import { buildBacktestsRoutes } from './backtests.routes.js';
import { BacktestsService } from './backtests.service.js';

/** Admin backtest runs (F-027b; DETECTION_RULES §14). */
export class BacktestsModule extends BaseModule {
  readonly name = 'backtests';
  readonly basePath = '/admin/backtests';

  override register(container: DependencyContainer): void {
    container.registerSingleton(BacktestsRepository);
    container.registerSingleton(BacktestsService);
    container.registerSingleton(BacktestsController);
    registerBacktestsDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildBacktestsRoutes(
      container.resolve(BacktestsController),
      container.resolve(AuthGuard),
    );
  }
}
