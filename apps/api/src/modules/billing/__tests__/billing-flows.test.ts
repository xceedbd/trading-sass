import 'reflect-metadata';
import { LoggerFactory, RecordingMailer } from '@app/core';
import { DatabaseClient, Prisma, type PrismaClient } from '@app/database';
import { IpnSignature, NowPaymentsGateway } from '@app/payment-gateway';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';
const IPN_SECRET = 'test-ipn-secret';

/** Stands in for the NOWPayments HTTP API: records invoice requests, answers like the real one. */
class FakeNowPayments {
  readonly bodies: Record<string, unknown>[] = [];
  readonly fetchFn = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(init?.body as string) as Record<string, unknown>;
    this.bodies.push(body);
    const id = String(Math.floor(Math.random() * 1e9));
    return new Response(JSON.stringify({ id, invoice_url: `https://pay.example/${id}` }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
}

describe('billing without payment keys', () => {
  it('the webhook answers 503 until the keys are set', async () => {
    const app = buildTestApp();
    const webhook = await request(app)
      .post('/api/v1/billing/webhooks/nowpayments')
      .send({ payment_id: 1 });
    expect(webhook.status).toBe(503);
    expect(webhook.body.error.code).toBe('PAYMENTS_UNAVAILABLE');
    expect(webhook.body.error.message).toContain('Payments are not available yet');
  });
});

describe.runIf(Boolean(dbUrl))('billing API with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  let planCode: string;
  let otherPlanCode: string;
  const planIds: string[] = [];
  const provider = new FakeNowPayments();

  const signup = async (role: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER') => {
    const email = `billing-${randomUUID()}@example.com`;
    await request(app).post('/api/v1/auth/register').send({
      email,
      password: PASSWORD,
      country: 'BD',
      acceptTerms: true,
      acceptRiskDisclosure: true,
      acceptPrivacyPolicy: true,
    });
    const user = await prisma.user.update({ where: { email }, data: { role } });
    const login = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    return { id: user.id, token: String(login.body.data.accessToken) };
  };
  const createPlan = async (price: string) => {
    const code = `BA_${randomUUID().slice(0, 8).toUpperCase()}`;
    const plan = await prisma.plan.create({
      data: {
        code,
        name: 'Billing API test',
        priceUsd: new Prisma.Decimal(price),
        maxSymbols: 5,
        maxBrokerAccounts: 1,
        allowedStyles: ['SCALP', 'DAY', 'SWING'],
        sortOrder: 950,
      },
    });
    planIds.push(plan.id);
    return code;
  };
  const checkout = (token: string, code: string) =>
    request(app)
      .post('/api/v1/billing/checkout')
      .set('Authorization', `Bearer ${token}`)
      .send({ planCode: code, payCurrency: 'usdttrc20' });
  const ipn = (orderId: string, status: string, paymentId = Math.floor(Math.random() * 1e9)) => {
    const body = {
      payment_id: paymentId,
      invoice_id: 1,
      payment_status: status,
      order_id: orderId,
      price_amount: 49,
      pay_currency: 'usdttrc20',
      pay_amount: 49.1,
      actually_paid: status === 'finished' ? 49.1 : 0,
    };
    return { body, sig: IpnSignature.sign(body, IPN_SECRET) };
  };
  const postIpn = (body: unknown, sig: string) =>
    request(app)
      .post('/api/v1/billing/webhooks/nowpayments')
      .set('content-type', 'application/json')
      .set(IpnSignature.HEADER, sig)
      .send(JSON.stringify(body));

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    const paymentGateway = new NowPaymentsGateway(
      LoggerFactory.silent(),
      { apiKey: 'test-key', ipnSecret: IPN_SECRET, sandbox: true },
      { fetchFn: provider.fetchFn },
    );
    app = buildTestApp({ prisma, mailer: new RecordingMailer(), paymentGateway });
    planCode = await createPlan('49.00');
    otherPlanCode = await createPlan('99.00');
  });
  afterAll(async () => {
    const invoices = await prisma.invoice.findMany({ where: { planId: { in: planIds } } });
    const subs = await prisma.subscription.findMany({ where: { planId: { in: planIds } } });
    await prisma.paymentWebhook.deleteMany({
      where: { invoiceId: { in: invoices.map((i) => i.id) } },
    });
    await prisma.invoice.deleteMany({ where: { planId: { in: planIds } } });
    await prisma.subscription.deleteMany({ where: { id: { in: subs.map((s) => s.id) } } });
    await prisma.plan.deleteMany({ where: { id: { in: planIds } } });
    await prisma.$disconnect();
  });

  it('requires sign-in', async () => {
    expect((await request(app).get('/api/v1/billing/subscription')).status).toBe(401);
    expect((await request(app).post('/api/v1/billing/checkout').send({})).status).toBe(401);
  });

  it('checkout issues one invoice with a payment link and re-uses it', async () => {
    const user = await signup();
    const first = await checkout(user.token, planCode);
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({ status: 'WAITING', amountUsd: '49.00' });
    expect(String(first.body.data.paymentUrl)).toMatch(/^https:\/\/pay\.example\//);
    const sent = provider.bodies.at(-1);
    expect(sent).toMatchObject({
      price_amount: 49,
      pay_currency: 'usdttrc20',
      order_id: first.body.data.id,
    });
    expect(String(sent?.['ipn_callback_url'])).toMatch(/\/billing\/webhooks\/nowpayments$/);

    const again = await checkout(user.token, planCode);
    expect(again.body.data.id).toBe(first.body.data.id);
    const list = await request(app)
      .get('/api/v1/billing/invoices')
      .set('Authorization', `Bearer ${user.token}`);
    expect(list.body.data).toHaveLength(1);

    const one = await request(app)
      .get(`/api/v1/billing/invoices/${String(first.body.data.id)}`)
      .set('Authorization', `Bearer ${user.token}`);
    expect(one.body.data).toMatchObject({ id: first.body.data.id, status: 'WAITING' });
    const stranger = await signup();
    const hidden = await request(app)
      .get(`/api/v1/billing/invoices/${String(first.body.data.id)}`)
      .set('Authorization', `Bearer ${stranger.token}`);
    expect(hidden.status).toBe(404);
  });

  it('unknown plans are 404 and missing consents block checkout', async () => {
    const user = await signup();
    expect((await checkout(user.token, 'NO_SUCH_PLAN')).status).toBe(404);
    await prisma.consent.deleteMany({ where: { userId: user.id, type: 'RISK_DISCLOSURE' } });
    const blocked = await checkout(user.token, planCode);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('CONSENT_REQUIRED');
  });

  it('a signed "finished" IPN activates the plan once; bad signatures are rejected', async () => {
    const user = await signup();
    const invoiceId = String((await checkout(user.token, planCode)).body.data.id);
    const paid = ipn(invoiceId, 'finished');

    const forged = await postIpn(paid.body, IpnSignature.sign(paid.body, 'wrong-secret'));
    expect(forged.status).toBe(401);
    const tampered = await postIpn({ ...paid.body, price_amount: 1 }, paid.sig);
    expect(tampered.status).toBe(401);

    const ok = await postIpn(paid.body, paid.sig);
    expect(ok.status).toBe(200);
    expect(ok.body.data.result).toBe('activated');
    const dup = await postIpn(paid.body, paid.sig);
    expect(dup.body.data.result).toBe('duplicate');

    const sub = await request(app)
      .get('/api/v1/billing/subscription')
      .set('Authorization', `Bearer ${user.token}`);
    expect(sub.body.data).toMatchObject({
      status: 'ACTIVE',
      plan: { code: planCode },
      entitlements: { signals: true, autoTrading: true },
    });
    const invoices = await request(app)
      .get('/api/v1/billing/invoices')
      .set('Authorization', `Bearer ${user.token}`);
    expect(invoices.body.data[0]).toMatchObject({ id: invoiceId, status: 'PAID' });

    // Switching plans while paying is not supported yet.
    const change = await checkout(user.token, otherPlanCode);
    expect(change.status).toBe(409);
    // Paying early for the same plan issues a renewal invoice.
    const renewal = await checkout(user.token, planCode);
    expect(renewal.status).toBe(201);
    expect(renewal.body.data.id).not.toBe(invoiceId);
  });

  it('an IPN for an unknown order is acknowledged and ignored', async () => {
    const stray = ipn('clunknown0000000000000000', 'finished');
    const res = await postIpn(stray.body, stray.sig);
    expect(res.status).toBe(200);
    expect(res.body.data.result).toBe('unknown_invoice');
  });

  it('admins can mark an invoice paid by hand; customers cannot', async () => {
    const user = await signup();
    const admin = await signup('ADMIN');
    const invoiceId = String((await checkout(user.token, planCode)).body.data.id);
    const path = `/api/v1/billing/admin/invoices/${invoiceId}/mark-paid`;

    const asCustomer = await request(app).post(path).set('Authorization', `Bearer ${user.token}`);
    expect(asCustomer.status).toBe(403);

    const res = await request(app).post(path).set('Authorization', `Bearer ${admin.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ invoice: { status: 'PAID' }, activated: true });
    const audit = await prisma.subscription.findFirst({ where: { userId: user.id } });
    expect(audit?.status).toBe('ACTIVE');
  });
});
