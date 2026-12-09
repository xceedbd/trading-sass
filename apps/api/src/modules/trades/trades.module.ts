import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { TradeAccounts } from './trade-accounts.js';
import { TradeTicketService } from './trade-ticket.service.js';
import { TradesController } from './trades.controller.js';
import { registerTradesDocs } from './trades.docs.js';
import { TradesRepository } from './trades.repository.js';
import { buildTradesRoutes } from './trades.routes.js';
import { TradesService } from './trades.service.js';

/** Manual trades from signals: ticket preview, placing, history (F-036). */
export class TradesModule extends BaseModule {
  readonly name = 'trades';
  readonly basePath = '/trades';

  override register(container: DependencyContainer): void {
    container.registerSingleton(TradesRepository);
    container.registerSingleton(TradeAccounts);
    container.registerSingleton(TradeTicketService);
    container.registerSingleton(TradesService);
    container.registerSingleton(TradesController);
    registerTradesDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildTradesRoutes(container.resolve(TradesController), container.resolve(AuthGuard));
  }
}
