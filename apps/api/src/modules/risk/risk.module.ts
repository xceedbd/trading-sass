import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { RiskController } from './risk.controller.js';
import { registerRiskDocs } from './risk.docs.js';
import { buildRiskRoutes } from './risk.routes.js';
import { RiskService } from './risk.service.js';

/**
 * Risk settings and daily loss state for customers, kill switch for admins
 * (F-035). Data access is the shared `TradingRepository` in @app/trading.
 */
export class RiskModule extends BaseModule {
  readonly name = 'risk';
  readonly basePath = '/risk';

  override register(container: DependencyContainer): void {
    container.registerSingleton(RiskService);
    container.registerSingleton(RiskController);
    registerRiskDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildRiskRoutes(container.resolve(RiskController), container.resolve(AuthGuard));
  }
}
