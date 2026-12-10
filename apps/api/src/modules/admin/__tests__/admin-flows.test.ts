import 'reflect-metadata';
import { RecordingMailer, StaticQueueMonitor } from '@app/core';
import { DatabaseClient, Prisma, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';

describe('admin routes without a session', () => {
  it('needs sign-in', async () => {
    const app = buildTestApp();
    expect((await request(app).get('/api/v1/admin/overview')).status).toBe(401);
    expect((await request(app).get('/api/v1/admin/users')).status).toBe(401);
  });
});

describe.runIf(Boolean(dbUrl))('admin with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  const emails: string[] = [];
  const queueMonitor = new StaticQueueMonitor({
    failed: {
      execution: [
        { id: 'execute:a:b', name: 'execute', reason: 'boom', attempts: 3, failedAt: null },
      ],
    },
  });
  type Who = { id: string; email: string; auth: Record<string, string> };
  let customer: Who;
  let admin: Who;
  let otherAdmin: Who;

  const signup = async (role: 'CUSTOMER' | 'ADMIN', name: string): Promise<Who> => {
    const email = `admin-${randomUUID()}@example.com`;
    emails.push(email);
    await request(app).post('/api/v1/auth/register').send({
      email,
      password: PASSWORD,
      name,
      country: 'BD',
      acceptTerms: true,
      acceptRiskDisclosure: true,
      acceptPrivacyPolicy: true,
    });
    const user = await prisma.user.update({
      where: { email },
      data: { role, status: 'ACTIVE', emailVerifiedAt: new Date() },
    });
    const login = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    return {
      id: user.id,
      email,
      auth: { Authorization: `Bearer ${String(login.body.data.accessToken)}` },
    };
  };

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    app = buildTestApp({ prisma, mailer: new RecordingMailer(), queueMonitor });
    customer = await signup('CUSTOMER', `Zed ${randomUUID().slice(0, 6)}`);
    admin = await signup('ADMIN', 'Boss');
    otherAdmin = await signup('ADMIN', 'Other boss');
    const plan = await prisma.plan.findFirstOrThrow({ orderBy: { sortOrder: 'asc' } });
    await prisma.subscription.create({
      data: { userId: customer.id, planId: plan.id, status: 'ACTIVE' },
    });
    await prisma.brokerAccount.create({
      data: {
        userId: customer.id,
        platform: 'MT5',
        server: 'Exness-MT5Trial8',
        login: String(Math.floor(Math.random() * 1e9)),
        providerAccountId: `ma-${randomUUID()}`,
        accessType: 'TRADING',
        isDemo: true,
        status: 'CONNECTED',
        autoTradeEnabled: true,
      },
    });
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { email: { in: emails } } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.brokerAccount.deleteMany({ where: { userId: { in: ids } } });
    await prisma.subscription.deleteMany({ where: { userId: { in: ids } } });
    await prisma.$disconnect();
  });

  it('is admin-only', async () => {
    expect((await request(app).get('/api/v1/admin/overview').set(customer.auth)).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/users').set(customer.auth)).status).toBe(403);
    const suspend = await request(app)
      .put(`/api/v1/admin/users/${admin.id}/status`)
      .set(customer.auth)
      .send({ status: 'SUSPENDED', reason: 'nope' });
    expect(suspend.status).toBe(403);
  });

  it('shows overview numbers with MRR from active subscriptions', async () => {
    const res = await request(app).get('/api/v1/admin/overview').set(admin.auth);
    expect(res.status).toBe(200);
    const data = res.body.data as {
      users: { total: number; active: number; newLast7Days: number };
      subscriptions: {
        byStatus: Record<string, number>;
        byPlan: { priceUsd: string; active: number }[];
      };
      mrrUsd: string;
      queues: { queue: string }[];
    };
    expect(data.users.active).toBeGreaterThanOrEqual(3);
    expect(data.users.total).toBeGreaterThanOrEqual(data.users.active);
    expect(data.subscriptions.byStatus['ACTIVE']).toBeGreaterThanOrEqual(1);
    const mrr = data.subscriptions.byPlan.reduce(
      (sum, p) => sum.plus(new Prisma.Decimal(p.priceUsd).times(p.active)),
      new Prisma.Decimal(0),
    );
    expect(data.mrrUsd).toBe(mrr.toFixed(2));
    expect(mrr.greaterThan(0)).toBe(true);
    expect(data.queues.map((q) => q.queue)).toContain('execution');
  });

  it('searches users and shows one with plan, accounts and auto trading', async () => {
    const res = await request(app)
      .get('/api/v1/admin/users')
      .query({ q: customer.email })
      .set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(1);
    expect(res.body.data[0]).toMatchObject({
      id: customer.id,
      role: 'CUSTOMER',
      status: 'ACTIVE',
      emailVerified: true,
      brokerAccounts: 1,
      autoTradingAccounts: 1,
      openTrades: 0,
      subscription: { status: 'ACTIVE' },
    });
    expect(res.body.data[0]).not.toHaveProperty('passwordHash');

    const one = await request(app).get(`/api/v1/admin/users/${customer.id}`).set(admin.auth);
    expect(one.status).toBe(200);
    expect(one.body.data.email).toBe(customer.email);
    const missing = await request(app)
      .get(`/api/v1/admin/users/${'c'.repeat(25)}`)
      .set(admin.auth);
    expect(missing.status).toBe(404);
  });

  it('suspends: signs out, stops auto trading, audits; then reactivates', async () => {
    const res = await request(app)
      .put(`/api/v1/admin/users/${customer.id}/status`)
      .set(admin.auth)
      .send({ status: 'SUSPENDED', reason: 'Chargeback review' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'SUSPENDED', autoTradingAccounts: 0 });
    expect(await prisma.session.count({ where: { userId: customer.id, revokedAt: null } })).toBe(0);
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: customer.email, password: PASSWORD });
    expect(login.status).not.toBe(200);
    const audit = await prisma.auditLog.findFirst({
      where: { entityId: customer.id, action: 'USER_SUSPEND' },
    });
    expect(audit).toMatchObject({ actorId: admin.id, entity: 'User' });
    expect(audit?.meta).toMatchObject({ reason: 'Chargeback review', autoTradingStopped: 1 });

    const again = await request(app)
      .put(`/api/v1/admin/users/${customer.id}/status`)
      .set(admin.auth)
      .send({ status: 'SUSPENDED', reason: 'Twice' });
    expect(again.status).toBe(200);
    expect(
      await prisma.auditLog.count({ where: { entityId: customer.id, action: 'USER_SUSPEND' } }),
    ).toBe(1);

    const back = await request(app)
      .put(`/api/v1/admin/users/${customer.id}/status`)
      .set(admin.auth)
      .send({ status: 'ACTIVE', reason: 'Resolved' });
    expect(back.status).toBe(200);
    expect(back.body.data).toMatchObject({ status: 'ACTIVE', autoTradingAccounts: 0 });
    const relogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: customer.email, password: PASSWORD });
    expect(relogin.status).toBe(200);
  });

  it('refuses to change yourself or another admin', async () => {
    const self = await request(app)
      .put(`/api/v1/admin/users/${admin.id}/status`)
      .set(admin.auth)
      .send({ status: 'SUSPENDED', reason: 'Oops' });
    expect(self.status).toBe(403);
    const other = await request(app)
      .put(`/api/v1/admin/users/${otherAdmin.id}/status`)
      .set(admin.auth)
      .send({ status: 'SUSPENDED', reason: 'Coup' });
    expect(other.status).toBe(403);
  });

  it('lists failed jobs of a known queue only', async () => {
    const res = await request(app).get('/api/v1/admin/queues/execution/failed').set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { id: 'execute:a:b', name: 'execute', reason: 'boom', attempts: 3, failedAt: null },
    ]);
    const bad = await request(app).get('/api/v1/admin/queues/nope/failed').set(admin.auth);
    expect(bad.status).toBe(400);
  });

  it('leaves /admin/backtests to its own module', async () => {
    const res = await request(app).get('/api/v1/admin/backtests').set(admin.auth);
    expect(res.status).toBe(200);
  });
});
