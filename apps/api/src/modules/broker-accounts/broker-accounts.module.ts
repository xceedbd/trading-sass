import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { AutoTradingService } from './auto-trading.service.js';
import { RateLimiterFactory } from '../../http/rate-limiter.js';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { BrokerAccountsController } from './broker-accounts.controller.js';
import { registerBrokerAccountsDocs } from './broker-accounts.docs.js';
import { BrokerAccountsRepository } from './broker-accounts.repository.js';
import { buildBrokerAccountsRoutes } from './broker-accounts.routes.js';
import { BrokerAccountsService } from './broker-accounts.service.js';

/** Connect, sync and remove customers' MT4/MT5 accounts (F-034). */
export class BrokerAccountsModule extends BaseModule {
  readonly name = 'broker-accounts';
  readonly basePath = '/broker-accounts';

  override register(container: DependencyContainer): void {
    container.registerSingleton(BrokerAccountsRepository);
    container.registerSingleton(BrokerAccountsService);
    container.registerSingleton(AutoTradingService);
    container.registerSingleton(BrokerAccountsController);
    registerBrokerAccountsDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildBrokerAccountsRoutes(
      container.resolve(BrokerAccountsController),
      container.resolve(AuthGuard),
      RateLimiterFactory.credentials(container),
    );
  }
}
