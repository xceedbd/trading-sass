import type { IMailer, Logger } from '@app/core';
import type { BillingPolicyRepository } from './billing-policy.repository.js';
import type { InvoiceIssuer } from './invoice-issuer.js';
import type { InvoiceRepository } from './invoice.repository.js';
import { SubscriptionLifecycle } from './subscription-lifecycle.js';
import type { SubscriptionRepository } from './subscription.repository.js';

export interface SweepResult {
  toGrace: number;
  expired: number;
  renewalInvoices: number;
  renewalErrors: number;
}

/**
 * The periodic billing job (FR-8): moves subscriptions ACTIVE → GRACE →
 * EXPIRED when their time is up, and issues one renewal invoice per period
 * `renewalReminderDays` before it ends. Safe to run often and in parallel:
 * transitions are conditional updates and an open invoice blocks a second one.
 */
export class SubscriptionSweeper {
  constructor(
    private readonly logger: Logger,
    private readonly subscriptions: SubscriptionRepository,
    private readonly invoices: InvoiceRepository,
    private readonly policies: BillingPolicyRepository,
    /** Null when payments aren't configured: transitions still run, renewals are skipped. */
    private readonly issuer: InvoiceIssuer | null,
    private readonly mailer: IMailer,
  ) {}

  async sweep(now: Date): Promise<SweepResult> {
    const policy = await this.policies.read();
    const result: SweepResult = { toGrace: 0, expired: 0, renewalInvoices: 0, renewalErrors: 0 };

    for (const sub of await this.subscriptions.dueForTransition(now)) {
      const next = SubscriptionLifecycle.due(sub, now, policy);
      if (next === null) continue;
      if (await this.subscriptions.transition(sub.id, sub.status, next)) {
        if (next.status === 'GRACE') result.toGrace++;
        else result.expired++;
      }
    }

    if (this.issuer === null) {
      this.logger.warn('payments not configured: renewal invoices skipped');
    } else {
      await this.renew(
        this.issuer,
        now,
        policy.renewalReminderDays,
        policy.defaultPayCurrency,
        result,
      );
    }
    this.logger.info({ ...result }, 'billing sweep done');
    return result;
  }

  private async renew(
    issuer: InvoiceIssuer,
    now: Date,
    reminderDays: number,
    payCurrency: string,
    result: SweepResult,
  ): Promise<void> {
    const endsBefore = SubscriptionLifecycle.addDays(now, reminderDays);
    for (const sub of await this.subscriptions.endingBefore(endsBefore)) {
      if (!sub.plan.isActive) continue; // retired plan: the user picks a new one
      if ((await this.invoices.findOpen({ subscriptionId: sub.id })) !== null) continue;
      try {
        const invoice = await issuer.issue({
          userId: sub.userId,
          plan: sub.plan,
          subscriptionId: sub.id,
          payCurrency,
          renewal: true,
        });
        result.renewalInvoices++;
        await this.mailer.send({
          to: sub.user.email,
          subject: `Renew your ${sub.plan.name} plan`,
          text: [
            `Your ${sub.plan.name} plan ends on ${sub.currentPeriodEnd?.toISOString().slice(0, 10) ?? 'soon'} (UTC).`,
            `Pay ${sub.plan.priceUsd.toFixed(2)} USD in USDT to keep signals and auto-trading running:`,
            '',
            invoice.paymentUrl ?? '',
          ].join('\n'),
        });
      } catch (error) {
        result.renewalErrors++;
        this.logger.error({ err: error, subscriptionId: sub.id }, 'renewal invoice failed');
      }
    }
  }
}
