import {
  LoggerFactory,
  RecordingMailer,
  type CreatedInvoice,
  type CreateInvoiceRequest,
  type IPaymentGateway,
  type PaymentNotification,
  type PaymentStatus,
} from '@app/core';
import { DatabaseClient, Prisma, type Plan, type PrismaClient } from '@app/database';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BillingPolicyRepository,
  InvoiceIssuer,
  InvoiceRepository,
  PaymentProcessor,
  PaymentWebhookRepository,
  SubscriptionRepository,
  SubscriptionSweeper,
} from '../index.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const logger = LoggerFactory.silent();
const DAY = 86_400_000;

class FakeGateway implements IPaymentGateway {
  readonly provider = 'NOWPAYMENTS' as const;
  readonly requests: CreateInvoiceRequest[] = [];
  fail = false;
  createInvoice(request: CreateInvoiceRequest): Promise<CreatedInvoice> {
    if (this.fail) return Promise.reject(new Error('provider down'));
    this.requests.push(request);
    const id = randomUUID();
    return Promise.resolve({ providerInvoiceId: id, paymentUrl: `https://pay.example/${id}` });
  }
  parseNotification(): PaymentNotification {
    throw new Error('not used');
  }
}

/** State-machine tests: paid, partial, expired, late, duplicates, renewal, grace, expiry. */
describe.runIf(Boolean(dbUrl))('billing with MySQL', () => {
  let prisma: PrismaClient;
  let plan: Plan;
  let invoices: InvoiceRepository;
  let subscriptions: SubscriptionRepository;
  let issuer: InvoiceIssuer;
  let processor: PaymentProcessor;
  const gateway = new FakeGateway();
  const mailer = new RecordingMailer();

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    invoices = new InvoiceRepository(prisma);
    subscriptions = new SubscriptionRepository(prisma);
    issuer = new InvoiceIssuer(logger, invoices, gateway, {
      apiBaseUrl: 'https://api.example.com/api/v1',
      webBaseUrl: 'https://app.example.com',
    });
    processor = new PaymentProcessor(logger, invoices, new PaymentWebhookRepository(prisma));
    plan = await prisma.plan.create({
      data: {
        code: `B_${randomUUID().slice(0, 8).toUpperCase()}`,
        name: 'Billing test',
        priceUsd: new Prisma.Decimal('49.00'),
        maxSymbols: 5,
        allowedStyles: ['SCALP', 'DAY', 'SWING'],
      },
    });
  });
  afterAll(async () => {
    const where = { planId: plan.id };
    const invoiceIds = (await prisma.invoice.findMany({ where })).map((i) => i.id);
    await prisma.paymentWebhook.deleteMany({ where: { invoiceId: { in: invoiceIds } } });
    await prisma.invoice.deleteMany({ where });
    await prisma.subscription.deleteMany({ where });
    await prisma.plan.delete({ where: { id: plan.id } });
    await prisma.$disconnect();
  });

  const newUser = () =>
    prisma.user.create({
      data: { email: `billing-${randomUUID()}@example.com`, passwordHash: 'x', country: 'BD' },
    });
  const checkout = async (userId: string) =>
    issuer.issue({ userId, plan, subscriptionId: null, payCurrency: 'usdttrc20', renewal: false });
  const notify = (
    orderId: string,
    providerStatus: string,
    status: PaymentStatus,
    paymentId = randomUUID(),
  ): PaymentNotification => ({
    providerPaymentId: paymentId,
    providerInvoiceId: null,
    orderId,
    status,
    providerStatus,
    priceAmountUsd: '49',
    payCurrency: 'usdttrc20',
    payAmount: '49.12',
    actuallyPaid: status === 'PARTIALLY_PAID' ? '20' : '49.12',
    idempotencyKey: `NOWPAYMENTS:${paymentId}:${providerStatus}`,
    payload: { payment_id: paymentId, payment_status: providerStatus },
  });

  it('checkout creates our invoice first and uses its id as the order id', async () => {
    const user = await newUser();
    const invoice = await checkout(user.id);
    expect(invoice).toMatchObject({ status: 'WAITING', periodDays: 30, payCurrency: 'usdttrc20' });
    expect(invoice.amountUsd.toFixed(2)).toBe('49.00');
    expect(invoice.paymentUrl).toMatch(/^https:\/\/pay\.example\//);
    expect(gateway.requests.at(-1)).toMatchObject({
      orderId: invoice.id,
      amountUsd: '49.00',
      callbackUrl: 'https://api.example.com/api/v1/billing/webhooks/nowpayments',
    });
  });

  it('a provider failure marks the invoice FAILED', async () => {
    const user = await newUser();
    gateway.fail = true;
    try {
      await expect(checkout(user.id)).rejects.toMatchObject({ code: 'EXTERNAL_SERVICE_ERROR' });
    } finally {
      gateway.fail = false;
    }
    const rows = await prisma.invoice.findMany({ where: { userId: user.id } });
    expect(rows.map((r) => r.status)).toEqual(['FAILED']);
  });

  it('waiting → partially paid never activates; finished activates once', async () => {
    const user = await newUser();
    const invoice = await checkout(user.id);
    const now = new Date('2026-12-09T12:00:00Z');
    const paymentId = randomUUID();

    expect(await processor.handle(notify(invoice.id, 'waiting', 'WAITING', paymentId), now)).toBe(
      'updated',
    );
    expect(
      await processor.handle(
        notify(invoice.id, 'partially_paid', 'PARTIALLY_PAID', paymentId),
        now,
      ),
    ).toBe('updated');
    const partial = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(partial.status).toBe('PARTIALLY_PAID');
    expect(partial.actuallyPaid?.toString()).toBe('20');
    expect(await subscriptions.currentForUser(user.id)).toBeNull();

    const finished = notify(invoice.id, 'finished', 'PAID', paymentId);
    expect(await processor.handle(finished, now)).toBe('activated');
    expect(await processor.handle(finished, now)).toBe('duplicate');

    const sub = await subscriptions.currentForUser(user.id);
    expect(sub).toMatchObject({ status: 'ACTIVE', planId: plan.id });
    expect(sub?.currentPeriodEnd).toEqual(new Date(now.getTime() + 30 * DAY));
    const paid = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(paid).toMatchObject({ status: 'PAID', subscriptionId: sub?.id, paidAt: now });

    // A late "confirming" can't undo the payment; a second payment can't extend twice.
    await processor.handle(notify(invoice.id, 'confirming', 'CONFIRMING', paymentId), now);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe(
      'PAID',
    );
    expect(await processor.handle(notify(invoice.id, 'finished', 'PAID'), now)).toBe('ignored');
    expect((await subscriptions.currentForUser(user.id))?.currentPeriodEnd).toEqual(
      sub?.currentPeriodEnd,
    );
    expect(await prisma.paymentWebhook.count({ where: { invoiceId: invoice.id } })).toBe(5);
  });

  it('a payment that arrives after the invoice expired still activates (late payment)', async () => {
    const user = await newUser();
    const invoice = await checkout(user.id);
    const now = new Date('2026-12-09T12:00:00Z');
    const paymentId = randomUUID();
    await processor.handle(notify(invoice.id, 'expired', 'EXPIRED', paymentId), now);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe(
      'EXPIRED',
    );
    expect(await processor.handle(notify(invoice.id, 'finished', 'PAID', paymentId), now)).toBe(
      'activated',
    );
    expect((await subscriptions.currentForUser(user.id))?.status).toBe('ACTIVE');
  });

  it('unknown invoices are logged and not applied', async () => {
    expect(
      await processor.handle(notify('clnotaninvoice000000000000', 'finished', 'PAID'), new Date()),
    ).toBe('unknown_invoice');
  });

  it('admins can mark an invoice paid manually (FR-10)', async () => {
    const user = await newUser();
    const invoice = await checkout(user.id);
    const sub = await processor.markPaidManually(
      invoice.id,
      new Date('2026-12-09T00:00:00Z'),
      'admin',
    );
    expect(sub?.status).toBe('ACTIVE');
    expect(await processor.markPaidManually(invoice.id, new Date(), 'admin')).toBeNull();
  });

  it('sweeps: renewal invoice 3 days before the end, then GRACE, then EXPIRED; renewal extends', async () => {
    const user = await newUser();
    const invoice = await checkout(user.id);
    const paidAt = new Date('2030-01-01T00:00:00Z');
    await processor.markPaidManually(invoice.id, paidAt, 'admin');
    const sub = await subscriptions.currentForUser(user.id);
    const subId = sub?.id ?? 'missing';
    const end = sub?.currentPeriodEnd ?? new Date();
    const sweeper = new SubscriptionSweeper(
      logger,
      subscriptions,
      invoices,
      new BillingPolicyRepository(prisma),
      issuer,
      mailer,
    );
    const at = (days: number) => new Date(end.getTime() + days * DAY);

    await sweeper.sweep(at(-4));
    expect(
      await prisma.invoice.count({ where: { subscriptionId: subId, status: 'WAITING' } }),
    ).toBe(0);

    const first = await sweeper.sweep(at(-3));
    expect(first.renewalInvoices).toBeGreaterThanOrEqual(1);
    const renewal = await prisma.invoice.findFirstOrThrow({
      where: { subscriptionId: subId, status: 'WAITING' },
    });
    expect(mailer.lastTo(user.email)?.text).toContain(renewal.paymentUrl ?? '-');
    await sweeper.sweep(at(-2));
    expect(
      await prisma.invoice.count({ where: { subscriptionId: subId, status: 'WAITING' } }),
    ).toBe(1);

    await sweeper.sweep(at(0.5));
    expect((await subscriptions.findById(subId))?.status).toBe('GRACE');

    // Paying the renewal during grace continues from the old end date.
    await processor.handle(notify(renewal.id, 'finished', 'PAID'), at(1));
    const renewed = await subscriptions.findById(subId);
    expect(renewed).toMatchObject({ status: 'ACTIVE', graceUntil: null });
    expect(renewed?.currentPeriodEnd).toEqual(at(30));

    // Without payment: GRACE → EXPIRED after graceDays.
    await sweeper.sweep(at(30.5));
    expect((await subscriptions.findById(subId))?.status).toBe('GRACE');
    await sweeper.sweep(at(32));
    expect((await subscriptions.findById(subId))?.status).toBe('EXPIRED');
  });
});
