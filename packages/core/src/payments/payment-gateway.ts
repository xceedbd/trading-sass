/** Invoice states, provider-neutral (mirrors the `InvoiceStatus` DB enum). */
export const PAYMENT_STATUSES = [
  'WAITING',
  'CONFIRMING',
  'PARTIALLY_PAID',
  'PAID',
  'EXPIRED',
  'FAILED',
  'REFUNDED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface CreateInvoiceRequest {
  /** Our invoice id; comes back in every notification. */
  orderId: string;
  /** Price in USD as a decimal string, e.g. "49.00". */
  amountUsd: string;
  /** Coin/network the customer pays with, e.g. `usdttrc20`. */
  payCurrency: string;
  description: string;
  /** Where the provider posts payment notifications (webhook). */
  callbackUrl: string;
  successUrl: string;
  cancelUrl: string;
}

export interface CreatedInvoice {
  providerInvoiceId: string;
  /** Hosted payment page the customer is sent to. */
  paymentUrl: string;
}

/** A verified payment notification (webhook), normalised. */
export interface PaymentNotification {
  providerPaymentId: string;
  providerInvoiceId: string | null;
  /** Our invoice id (`orderId` from `createInvoice`). */
  orderId: string | null;
  status: PaymentStatus;
  /** Provider's own status word, kept for logs. */
  providerStatus: string;
  priceAmountUsd: string | null;
  payCurrency: string | null;
  payAmount: string | null;
  actuallyPaid: string | null;
  /** Unique per payment + status, so a repeated webhook is processed once. */
  idempotencyKey: string;
  payload: Record<string, unknown>;
}

/**
 * Crypto payment provider (CLAUDE.md §4.3). The NOWPayments implementation is
 * in `@app/payment-gateway`; register it under `TOKENS.PaymentGateway`.
 */
export interface IPaymentGateway {
  readonly provider: 'NOWPAYMENTS';
  createInvoice(request: CreateInvoiceRequest): Promise<CreatedInvoice>;
  /**
   * Verifies the signature over the exact raw body and parses it. Throws
   * `InvalidSignatureError` when the signature is missing or wrong.
   */
  parseNotification(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): PaymentNotification;
}
