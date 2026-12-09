import { BaseRepository } from '@app/core';
import {
  Prisma,
  type Invoice,
  type InvoiceStatus,
  type PrismaClient,
  type Subscription,
} from '@app/database';
import type { SubscriptionState } from './subscription-lifecycle.js';

export const OPEN_INVOICE_STATUSES: InvoiceStatus[] = ['WAITING', 'CONFIRMING', 'PARTIALLY_PAID'];

export interface NewInvoice {
  userId: string;
  planId: string;
  subscriptionId: string | null;
  amountUsd: string;
  payCurrency: string;
  periodDays: number;
}

export interface NotificationUpdate {
  status: InvoiceStatus;
  providerPaymentId: string;
  payCurrency: string | null;
  payAmount: string | null;
  actuallyPaid: string | null;
}

/** Invoices, plus the one transaction that turns a paid invoice into subscription time. */
export class InvoiceRepository extends BaseRepository<
  Invoice,
  Prisma.InvoiceWhereInput,
  Prisma.InvoiceUncheckedCreateInput,
  Prisma.InvoiceUncheckedUpdateInput,
  Prisma.InvoiceOrderByWithRelationInput
> {
  protected readonly entityName = 'Invoice';

  constructor(private readonly prisma: PrismaClient) {
    super(prisma.invoice);
  }

  createPending(invoice: NewInvoice): Promise<Invoice> {
    return this.prisma.invoice.create({
      data: { ...invoice, amountUsd: new Prisma.Decimal(invoice.amountUsd), status: 'WAITING' },
    });
  }

  attachProvider(id: string, providerInvoiceId: string, paymentUrl: string): Promise<Invoice> {
    return this.prisma.invoice.update({ where: { id }, data: { providerInvoiceId, paymentUrl } });
  }

  /** An unpaid invoice the user can still pay, newest first. */
  findOpen(where: {
    userId?: string;
    planId?: string;
    subscriptionId?: string;
  }): Promise<Invoice | null> {
    return this.prisma.invoice.findFirst({
      where: { ...where, status: { in: OPEN_INVOICE_STATUSES }, paymentUrl: { not: null } },
      orderBy: { createdAt: 'desc' },
    });
  }

  listForUser(userId: string): Promise<Invoice[]> {
    return this.prisma.invoice.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  /**
   * Records a provider update. PAID and REFUNDED are final: a late
   * "confirming" can't move a paid invoice back; only a refund can follow PAID.
   */
  async applyNotification(id: string, update: NotificationUpdate): Promise<boolean> {
    const allowedFrom: InvoiceStatus[] =
      update.status === 'REFUNDED'
        ? [...OPEN_INVOICE_STATUSES, 'EXPIRED', 'FAILED', 'PAID']
        : [...OPEN_INVOICE_STATUSES, 'EXPIRED', 'FAILED'];
    const { count } = await this.prisma.invoice.updateMany({
      where: { id, status: { in: allowedFrom } },
      data: {
        status: update.status,
        providerPaymentId: update.providerPaymentId,
        ...(update.payCurrency === null ? {} : { payCurrency: update.payCurrency }),
        ...(update.payAmount === null ? {} : { payAmount: new Prisma.Decimal(update.payAmount) }),
        ...(update.actuallyPaid === null
          ? {}
          : { actuallyPaid: new Prisma.Decimal(update.actuallyPaid) }),
      },
    });
    return count === 1;
  }

  /**
   * In one transaction: mark the invoice PAID (only if not already PAID or
   * REFUNDED) and create or extend the user's subscription with `next`.
   * Returns the subscription, or null when the invoice was already settled.
   */
  async settle(
    invoiceId: string,
    paidAt: Date,
    next: (current: Subscription | null, invoice: Invoice) => SubscriptionState,
  ): Promise<Subscription | null> {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.invoice.updateMany({
        where: { id: invoiceId, status: { notIn: ['PAID', 'REFUNDED'] } },
        data: { status: 'PAID', paidAt },
      });
      if (claimed.count === 0) return null;
      const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
      const current =
        invoice.subscriptionId === null
          ? await tx.subscription.findFirst({
              where: { userId: invoice.userId, status: { not: 'CANCELLED' } },
              orderBy: { createdAt: 'desc' },
            })
          : await tx.subscription.findUnique({ where: { id: invoice.subscriptionId } });
      const state = next(current, invoice);
      const subscription =
        current === null
          ? await tx.subscription.create({
              data: { userId: invoice.userId, planId: invoice.planId, ...state },
            })
          : await tx.subscription.update({
              where: { id: current.id },
              data: { planId: invoice.planId, ...state },
            });
      await tx.invoice.update({
        where: { id: invoiceId },
        data: { subscriptionId: subscription.id },
      });
      return subscription;
    });
  }
}
