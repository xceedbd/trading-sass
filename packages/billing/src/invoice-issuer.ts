import { ExternalServiceError, type IPaymentGateway, type Logger } from '@app/core';
import type { Invoice, Plan } from '@app/database';
import type { InvoiceRepository } from './invoice.repository.js';

export interface BillingUrls {
  /** Public API base, e.g. https://api.example.com/api/v1 (for the IPN callback). */
  apiBaseUrl: string;
  /** Web app base, e.g. https://app.example.com (return pages). */
  webBaseUrl: string;
}

export const NOWPAYMENTS_WEBHOOK_PATH = '/billing/webhooks/nowpayments';

/**
 * Creates our invoice row first (its id is the order id), then the hosted
 * provider invoice. If the provider fails, the row is marked FAILED.
 */
export class InvoiceIssuer {
  constructor(
    private readonly logger: Logger,
    private readonly invoices: InvoiceRepository,
    private readonly gateway: IPaymentGateway,
    private readonly urls: BillingUrls,
  ) {}

  async issue(input: {
    userId: string;
    plan: Plan;
    subscriptionId: string | null;
    payCurrency: string;
    renewal: boolean;
  }): Promise<Invoice> {
    const invoice = await this.invoices.createPending({
      userId: input.userId,
      planId: input.plan.id,
      subscriptionId: input.subscriptionId,
      amountUsd: input.plan.priceUsd.toFixed(2),
      payCurrency: input.payCurrency,
      periodDays: input.plan.intervalDays,
    });
    const web = this.urls.webBaseUrl.replace(/\/$/, '');
    try {
      const created = await this.gateway.createInvoice({
        orderId: invoice.id,
        amountUsd: input.plan.priceUsd.toFixed(2),
        payCurrency: input.payCurrency,
        description: `${input.plan.name} plan, ${String(input.plan.intervalDays)} days${input.renewal ? ' (renewal)' : ''}`,
        callbackUrl: `${this.urls.apiBaseUrl.replace(/\/$/, '')}${NOWPAYMENTS_WEBHOOK_PATH}`,
        successUrl: `${web}/billing?invoice=${invoice.id}&status=paid`,
        cancelUrl: `${web}/billing?invoice=${invoice.id}`,
      });
      return await this.invoices.attachProvider(
        invoice.id,
        created.providerInvoiceId,
        created.paymentUrl,
      );
    } catch (error) {
      await this.invoices.update(invoice.id, { status: 'FAILED' });
      this.logger.error({ err: error, invoiceId: invoice.id }, 'creating provider invoice failed');
      throw error instanceof ExternalServiceError
        ? error
        : new ExternalServiceError('payments', 'could not create invoice', undefined, error);
    }
  }
}
