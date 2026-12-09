import { BaseModule, type DependencyContainer } from '@app/core';
import type { Router } from 'express';
import { ApiDocs } from '../../openapi/openapi-registry.js';
import { AuthGuard } from '../auth/index.js';
import { BillingController } from './billing.controller.js';
import { registerBillingDocs } from './billing.docs.js';
import { buildBillingRoutes } from './billing.routes.js';
import { BILLING_TOKENS, BillingService, optionalGateway } from './billing.service.js';

/** USDT checkout, invoices, subscription status and NOWPayments webhooks. */
export class BillingModule extends BaseModule {
  readonly name = 'billing';
  readonly basePath = '/billing';

  override register(container: DependencyContainer): void {
    container.registerInstance(BILLING_TOKENS.Gateway, { gateway: optionalGateway(container) });
    container.registerSingleton(BillingService);
    container.registerSingleton(BillingController);
    registerBillingDocs(container.resolve(ApiDocs));
  }

  override routes(container: DependencyContainer): Router {
    return buildBillingRoutes(container.resolve(BillingController), container.resolve(AuthGuard));
  }
}
