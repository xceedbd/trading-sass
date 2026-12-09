import type { PaymentStatus } from '@app/core';
import { z } from 'zod';

/** Numbers or numeric strings; kept as strings so amounts never become floats in our maths. */
const amount = z
  .union([z.number(), z.string()])
  .nullish()
  .transform((v) => (v === null || v === undefined || v === '' ? null : String(v)));
const id = z.union([z.number(), z.string()]).transform((v) => String(v));

export const invoiceResponseSchema = z.object({
  id,
  invoice_url: z.url(),
});

/** IPN body. Only the fields we use are checked; the rest is kept in `payload`. */
export const ipnSchema = z.looseObject({
  payment_id: id,
  invoice_id: id.nullish(),
  payment_status: z.string().min(1),
  order_id: z.string().nullish(),
  price_amount: amount,
  pay_currency: z.string().nullish(),
  pay_amount: amount,
  actually_paid: amount,
});

/** NOWPayments payment_status → our invoice status. */
export const STATUS_MAP: Record<string, PaymentStatus> = {
  waiting: 'WAITING',
  confirming: 'CONFIRMING',
  confirmed: 'CONFIRMING',
  sending: 'CONFIRMING',
  partially_paid: 'PARTIALLY_PAID',
  finished: 'PAID',
  failed: 'FAILED',
  refunded: 'REFUNDED',
  expired: 'EXPIRED',
};
