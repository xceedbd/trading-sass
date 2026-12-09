import type { BadgeTone } from '@app/ui';
import type { InvoiceStatus, SubscriptionStatus } from '@app/shared';

const INVOICE: Record<InvoiceStatus, { label: string; tone: BadgeTone }> = {
  WAITING: { label: 'Waiting for payment', tone: 'warning' },
  CONFIRMING: { label: 'Confirming on chain', tone: 'warning' },
  PARTIALLY_PAID: { label: 'Partially paid', tone: 'warning' },
  PAID: { label: 'Paid', tone: 'success' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
  FAILED: { label: 'Failed', tone: 'danger' },
  REFUNDED: { label: 'Refunded', tone: 'neutral' },
};

const SUBSCRIPTION: Record<SubscriptionStatus, { label: string; tone: BadgeTone }> = {
  TRIAL: { label: 'Trial', tone: 'success' },
  PENDING_PAYMENT: { label: 'Waiting for payment', tone: 'warning' },
  ACTIVE: { label: 'Active', tone: 'success' },
  GRACE: { label: 'Payment overdue', tone: 'warning' },
  EXPIRED: { label: 'Expired', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};

export const invoiceStatus = (status: InvoiceStatus) => INVOICE[status];
export const subscriptionStatus = (status: SubscriptionStatus) => SUBSCRIPTION[status];

/** Statuses where the customer can still pay (or the payment is on its way). */
export const isInvoiceOpen = (status: InvoiceStatus): boolean =>
  status === 'WAITING' || status === 'CONFIRMING' || status === 'PARTIALLY_PAID';
