import {
  BaseGateway,
  ExternalServiceError,
  InvalidSignatureError,
  type CreatedInvoice,
  type CreateInvoiceRequest,
  type GatewayOptions,
  type IPaymentGateway,
  type Logger,
  type PaymentNotification,
} from '@app/core';
import { IpnSignature } from './ipn-signature.js';
import { invoiceResponseSchema, ipnSchema, STATUS_MAP } from './nowpayments.schemas.js';

export interface NowPaymentsConfig {
  apiKey: string;
  ipnSecret: string;
  /** Use https://api-sandbox.nowpayments.io (test coins, no real money). */
  sandbox: boolean;
}

export const NOWPAYMENTS_URLS = {
  live: 'https://api.nowpayments.io/v1',
  sandbox: 'https://api-sandbox.nowpayments.io/v1',
} as const;

/** NOWPayments: hosted USDT invoices + signed IPN webhooks. */
export class NowPaymentsGateway extends BaseGateway implements IPaymentGateway {
  readonly provider = 'NOWPAYMENTS' as const;
  private readonly ipnSecret: string;

  constructor(
    logger: Logger,
    config: NowPaymentsConfig,
    options: Partial<Pick<GatewayOptions, 'fetchFn' | 'sleepFn' | 'clock' | 'timeoutMs'>> = {},
  ) {
    super(logger, {
      name: 'NOWPayments',
      baseUrl: config.sandbox ? NOWPAYMENTS_URLS.sandbox : NOWPAYMENTS_URLS.live,
      defaultHeaders: { 'x-api-key': config.apiKey },
      ...options,
    });
    this.ipnSecret = config.ipnSecret;
  }

  /** Creates a hosted invoice. Not retried (POST), so a customer is never billed twice. */
  async createInvoice(request: CreateInvoiceRequest): Promise<CreatedInvoice> {
    const res = await this.request('POST', '/invoice', {
      body: {
        // NOWPayments wants a JSON number; a 2-decimal USD price is exact enough to serialise.
        price_amount: Number(request.amountUsd),
        price_currency: 'usd',
        pay_currency: request.payCurrency,
        order_id: request.orderId,
        order_description: request.description,
        ipn_callback_url: request.callbackUrl,
        success_url: request.successUrl,
        cancel_url: request.cancelUrl,
      },
      schema: invoiceResponseSchema,
    });
    return { providerInvoiceId: res.id, paymentUrl: res.invoice_url };
  }

  parseNotification(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): PaymentNotification {
    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      throw new InvalidSignatureError(this.name);
    }
    if (!IpnSignature.verify(payload, headers[IpnSignature.HEADER], this.ipnSecret)) {
      this.logger.warn('NOWPayments IPN with an invalid signature rejected');
      throw new InvalidSignatureError(this.name);
    }
    const parsed = ipnSchema.safeParse(payload);
    if (!parsed.success) {
      throw new ExternalServiceError(this.name, 'unexpected IPN body', undefined, parsed.error);
    }
    const ipn = parsed.data;
    const status = STATUS_MAP[ipn.payment_status];
    if (status === undefined) {
      throw new ExternalServiceError(this.name, `unknown payment_status ${ipn.payment_status}`);
    }
    return {
      providerPaymentId: ipn.payment_id,
      providerInvoiceId: ipn.invoice_id ?? null,
      orderId: ipn.order_id ?? null,
      status,
      providerStatus: ipn.payment_status,
      priceAmountUsd: ipn.price_amount,
      payCurrency: ipn.pay_currency ?? null,
      payAmount: ipn.pay_amount,
      actuallyPaid: ipn.actually_paid,
      idempotencyKey: `NOWPAYMENTS:${ipn.payment_id}:${ipn.payment_status}`,
      payload: payload as Record<string, unknown>,
    };
  }
}
