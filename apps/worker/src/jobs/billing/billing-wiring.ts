import {
  BillingPolicyRepository,
  InvoiceIssuer,
  InvoiceRepository,
  SubscriptionRepository,
  SubscriptionSweeper,
} from '@app/billing';
import { LogMailer, type IMailer, type IPaymentGateway, type Logger } from '@app/core';
import type { PrismaClient } from '@app/database';
import { NowPaymentsGateway } from '@app/payment-gateway';
import type { WorkerConfig } from '../../config/worker-env.js';

/** Builds the sweeper from config: renewals only when the NOWPayments keys are set. */
export class BillingWiring {
  static gateway(config: WorkerConfig, logger: Logger): IPaymentGateway | null {
    const apiKey = config.get('NOWPAYMENTS_API_KEY');
    const ipnSecret = config.get('NOWPAYMENTS_IPN_SECRET');
    if (apiKey === undefined || ipnSecret === undefined) return null;
    return new NowPaymentsGateway(logger, {
      apiKey,
      ipnSecret,
      sandbox: config.get('NOWPAYMENTS_SANDBOX'),
    });
  }

  static sweeper(
    config: WorkerConfig,
    logger: Logger,
    prisma: PrismaClient,
    gateway: IPaymentGateway | null,
    mailer: IMailer = new LogMailer(logger),
  ): SubscriptionSweeper {
    const invoices = new InvoiceRepository(prisma);
    const issuer =
      gateway === null
        ? null
        : new InvoiceIssuer(logger, invoices, gateway, {
            apiBaseUrl: config.get('API_PUBLIC_URL'),
            webBaseUrl: config.get('WEB_BASE_URL'),
          });
    return new SubscriptionSweeper(
      logger,
      new SubscriptionRepository(prisma),
      invoices,
      new BillingPolicyRepository(prisma),
      issuer,
      mailer,
    );
  }
}
