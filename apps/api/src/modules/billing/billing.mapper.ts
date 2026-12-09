import { SubscriptionLifecycle } from '@app/billing';
import type { Invoice, Plan, Subscription } from '@app/database';
import type { InvoiceDto, SubscriptionDto } from '@app/shared';
import { PlanMapper } from '../plans/index.js';

export class BillingMapper {
  static invoice(invoice: Invoice): InvoiceDto {
    return {
      id: invoice.id,
      planId: invoice.planId,
      status: invoice.status,
      amountUsd: invoice.amountUsd.toFixed(2),
      payCurrency: invoice.payCurrency,
      paymentUrl: invoice.paymentUrl,
      periodDays: invoice.periodDays,
      createdAt: invoice.createdAt.toISOString(),
      paidAt: invoice.paidAt?.toISOString() ?? null,
    };
  }

  static subscription(sub: (Subscription & { plan: Plan }) | null): SubscriptionDto | null {
    if (sub === null) return null;
    return {
      id: sub.id,
      status: sub.status,
      plan: PlanMapper.toDto(sub.plan),
      currentPeriodStart: sub.currentPeriodStart?.toISOString() ?? null,
      currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
      graceUntil: sub.graceUntil?.toISOString() ?? null,
      entitlements: SubscriptionLifecycle.entitlements(sub.status),
    };
  }
}
