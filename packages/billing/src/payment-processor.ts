import type { Logger, PaymentNotification } from '@app/core';
import type { Subscription } from '@app/database';
import type { InvoiceRepository } from './invoice.repository.js';
import type { PaymentWebhookRepository } from './payment-webhook.repository.js';
import { SubscriptionLifecycle } from './subscription-lifecycle.js';

export type ProcessResult = 'duplicate' | 'unknown_invoice' | 'ignored' | 'updated' | 'activated';

/**
 * Applies verified payment notifications. Idempotent: each
 * `payment id + status` is processed once, PAID extends a subscription once,
 * and out-of-order updates never undo a payment (CLAUDE.md §4.10).
 */
export class PaymentProcessor {
  constructor(
    private readonly logger: Logger,
    private readonly invoices: InvoiceRepository,
    private readonly webhooks: PaymentWebhookRepository,
  ) {}

  async handle(notification: PaymentNotification, now: Date): Promise<ProcessResult> {
    const invoice =
      notification.orderId === null ? null : await this.invoices.findById(notification.orderId);
    const webhookId = await this.webhooks.record({
      provider: 'NOWPAYMENTS',
      idempotencyKey: notification.idempotencyKey,
      invoiceId: invoice?.id ?? null,
      payload: notification.payload,
    });
    if (webhookId === null) return 'duplicate';
    if (invoice === null) {
      this.logger.warn({ orderId: notification.orderId }, 'payment for an unknown invoice');
      await this.webhooks.finish(webhookId, now, 'unknown invoice');
      return 'unknown_invoice';
    }

    try {
      const result = await this.apply(invoice.id, notification, now);
      await this.webhooks.finish(webhookId, now);
      return result;
    } catch (error) {
      await this.webhooks.finish(webhookId, now, error instanceof Error ? error.message : 'error');
      throw error;
    }
  }

  /** FR-10: an admin confirms a payment received outside the provider. */
  async markPaidManually(
    invoiceId: string,
    now: Date,
    actorId: string,
  ): Promise<Subscription | null> {
    const subscription = await this.settle(invoiceId, now);
    this.logger.info(
      { invoiceId, actorId, activated: subscription !== null },
      'invoice marked paid manually',
    );
    return subscription;
  }

  private async apply(
    invoiceId: string,
    n: PaymentNotification,
    now: Date,
  ): Promise<ProcessResult> {
    const changed = await this.invoices.applyNotification(invoiceId, {
      status: n.status === 'PAID' ? 'CONFIRMING' : n.status,
      providerPaymentId: n.providerPaymentId,
      payCurrency: n.payCurrency,
      payAmount: n.payAmount,
      actuallyPaid: n.actuallyPaid,
    });
    if (n.status === 'PAID') {
      // Paid even if our invoice had expired: the customer's money arrived late.
      return (await this.settle(invoiceId, now)) === null ? 'ignored' : 'activated';
    }
    if (n.status === 'REFUNDED') {
      this.logger.warn({ invoiceId }, 'invoice refunded: review the subscription manually');
    }
    return changed ? 'updated' : 'ignored';
  }

  private settle(invoiceId: string, paidAt: Date): Promise<Subscription | null> {
    return this.invoices.settle(invoiceId, paidAt, (current, invoice) =>
      SubscriptionLifecycle.afterPayment(current, invoice.periodDays, paidAt),
    );
  }
}
