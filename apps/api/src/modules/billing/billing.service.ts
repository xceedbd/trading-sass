import {
  InvoiceIssuer,
  InvoiceRepository,
  PaymentProcessor,
  PaymentWebhookRepository,
  SubscriptionRepository,
  type ProcessResult,
} from '@app/billing';
import {
  BaseService,
  NotFoundError,
  inject,
  injectable,
  TOKENS,
  type DependencyContainer,
  type IClock,
  type IPaymentGateway,
  type Logger,
} from '@app/core';
import type { PrismaClient } from '@app/database';
import type { CheckoutDto, InvoiceDto, MarkPaidResult, SubscriptionDto } from '@app/shared';
import { API_TOKENS } from '../../bootstrap/tokens.js';
import type { ApiConfig } from '../../config/api-env.js';
import { EligibilityService } from '../consents/index.js';
import { PlansService } from '../plans/index.js';
import { PaymentsUnavailableError, PlanChangeNotSupportedError } from './billing.errors.js';
import { BillingMapper } from './billing.mapper.js';
import { AuditService } from '../audit/audit.service.js';

/** Resolves the optional payment gateway (absent until the NOWPayments keys are set). */
export const optionalGateway = (container: DependencyContainer): IPaymentGateway | null =>
  container.isRegistered(TOKENS.PaymentGateway, true)
    ? container.resolve<IPaymentGateway>(TOKENS.PaymentGateway)
    : null;

export const BILLING_TOKENS = { Gateway: Symbol.for('api.billing.Gateway') } as const;

/** tsyringe cannot hold a null instance, so the optional gateway is boxed. */
export interface OptionalGateway {
  readonly gateway: IPaymentGateway | null;
}

/** Checkout, invoices, subscription status, webhooks (uses the shared @app/billing domain). */
@injectable()
export class BillingService extends BaseService {
  private readonly invoices: InvoiceRepository;
  private readonly subscriptions: SubscriptionRepository;
  private readonly processor: PaymentProcessor;
  private readonly issuer: InvoiceIssuer | null;
  private readonly gateway: IPaymentGateway | null;

  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) private readonly clock: IClock,
    @inject(TOKENS.Config) config: ApiConfig,
    @inject(API_TOKENS.Prisma) prisma: PrismaClient,
    @inject(BILLING_TOKENS.Gateway) optional: OptionalGateway,
    private readonly plans: PlansService,
    private readonly eligibility: EligibilityService,
    private readonly audit: AuditService,
  ) {
    super(logger);
    this.gateway = optional.gateway;
    const gateway = this.gateway;
    this.invoices = new InvoiceRepository(prisma);
    this.subscriptions = new SubscriptionRepository(prisma);
    this.processor = new PaymentProcessor(
      this.logger,
      this.invoices,
      new PaymentWebhookRepository(prisma),
    );
    this.issuer =
      gateway === null
        ? null
        : new InvoiceIssuer(this.logger, this.invoices, gateway, {
            apiBaseUrl: config.get('API_PUBLIC_URL'),
            webBaseUrl: config.get('WEB_BASE_URL'),
          });
  }

  /** FR-6: an invoice for the chosen plan (re-uses an open one for the same plan). */
  async checkout(userId: string, dto: CheckoutDto): Promise<InvoiceDto> {
    if (this.issuer === null) throw new PaymentsUnavailableError();
    await this.eligibility.assertCanSubscribe(userId);
    const plan = await this.plans.getActiveByCode(dto.planCode);
    const current = await this.subscriptions.currentForUser(userId);
    const paying = current !== null && (current.status === 'ACTIVE' || current.status === 'GRACE');
    if (paying && current.planId !== plan.id) throw new PlanChangeNotSupportedError();

    const open = await this.invoices.findOpen({ userId, planId: plan.id });
    if (open !== null) return BillingMapper.invoice(open);
    const invoice = await this.issuer.issue({
      userId,
      plan,
      subscriptionId: paying ? current.id : null,
      payCurrency: dto.payCurrency,
      renewal: paying,
    });
    return BillingMapper.invoice(invoice);
  }

  async invoicesOf(userId: string): Promise<InvoiceDto[]> {
    return (await this.invoices.listForUser(userId)).map((i) => BillingMapper.invoice(i));
  }

  /** One of the caller's invoices; someone else's invoice is reported as missing. */
  async invoiceOf(userId: string, invoiceId: string): Promise<InvoiceDto> {
    const invoice = await this.invoices.findById(invoiceId);
    if (invoice?.userId !== userId) throw new NotFoundError('Invoice', invoiceId);
    return BillingMapper.invoice(invoice);
  }

  async subscriptionOf(userId: string): Promise<SubscriptionDto | null> {
    return BillingMapper.subscription(await this.subscriptions.currentForUser(userId));
  }

  /** NOWPayments IPN: verify, then apply once. */
  async webhook(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): Promise<ProcessResult> {
    if (this.gateway === null) throw new PaymentsUnavailableError();
    const notification = this.gateway.parseNotification(rawBody, headers);
    const result = await this.processor.handle(notification, this.clock.now());
    this.logger.info(
      { orderId: notification.orderId, status: notification.status, result },
      'payment notification',
    );
    return result;
  }

  /** FR-10. */
  async markPaid(invoiceId: string, actorId: string): Promise<MarkPaidResult> {
    await this.invoices.findByIdOrThrow(invoiceId);
    const sub = await this.processor.markPaidManually(invoiceId, this.clock.now(), actorId);
    const invoice = BillingMapper.invoice(await this.invoices.findByIdOrThrow(invoiceId));
    await this.audit.record({
      actorId,
      action: 'INVOICE_MARK_PAID',
      entity: 'Invoice',
      entityId: invoiceId,
      meta: { amountUsd: invoice.amountUsd, status: invoice.status, activated: sub !== null },
    });
    return { invoice, activated: sub !== null };
  }
}
