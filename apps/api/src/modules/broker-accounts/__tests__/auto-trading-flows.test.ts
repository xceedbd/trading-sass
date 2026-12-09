import 'reflect-metadata';
import { FixedClock, RecordingMailer } from '@app/core';
import { DatabaseClient, Prisma, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';
import { Totp } from '../../auth/services/totp.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';

describe.runIf(Boolean(dbUrl))('auto-trading opt-in with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  const clock = new FixedClock('2026-12-09T12:00:00Z');
  const emails: string[] = [];
  const planIds: string[] = [];

  const code = (secret: string, offsetSteps: number) =>
    Totp.codeAt(secret, Totp.stepAt(clock.now()) + offsetSteps);

  /** A customer with a plan, optionally with 2FA on (returns the TOTP secret). */
  const customer = async (opts: {
    twoFactor: boolean;
    allowAutoTrading?: boolean;
    status?: 'ACTIVE' | 'GRACE';
  }) => {
    const email = `auto-${randomUUID()}@example.com`;
    emails.push(email);
    const reg = await request(app).post('/api/v1/auth/register').send({
      email,
      password: PASSWORD,
      country: 'BD',
      acceptTerms: true,
      acceptRiskDisclosure: true,
      acceptPrivacyPolicy: true,
    });
    const auth = { Authorization: `Bearer ${String(reg.body.data.accessToken)}` };
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const plan = await prisma.plan.create({
      data: {
        code: `AT_${randomUUID().slice(0, 8).toUpperCase()}`,
        name: 'Auto test',
        priceUsd: new Prisma.Decimal('49.00'),
        maxSymbols: 5,
        maxBrokerAccounts: 3,
        allowAutoTrading: opts.allowAutoTrading ?? true,
        allowedStyles: ['DAY'],
        sortOrder: 986,
      },
    });
    planIds.push(plan.id);
    await prisma.subscription.create({
      data: { userId: user.id, planId: plan.id, status: opts.status ?? 'ACTIVE' },
    });
    let secret = '';
    if (opts.twoFactor) {
      const setup = await request(app).post('/api/v1/auth/2fa/setup').set(auth);
      secret = String(setup.body.data.secret);
      await request(app)
        .post('/api/v1/auth/2fa/enable')
        .set(auth)
        .send({ code: code(secret, 0) });
    }
    return { id: user.id, auth, secret };
  };
  const account = (userId: string, over: Partial<Prisma.BrokerAccountUncheckedCreateInput> = {}) =>
    prisma.brokerAccount.create({
      data: {
        userId,
        platform: 'MT5',
        server: 'Exness-MT5Trial8',
        login: String(Math.floor(Math.random() * 1e9)),
        providerAccountId: `ma-${randomUUID()}`,
        accessType: 'TRADING',
        isDemo: true,
        status: 'CONNECTED',
        ...over,
      },
    });
  const toggle = (auth: Record<string, string>, id: string, body: object) =>
    request(app).put(`/api/v1/broker-accounts/${id}/auto-trading`).set(auth).send(body);

  beforeAll(() => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    app = buildTestApp({ prisma, clock, mailer: new RecordingMailer() });
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { email: { in: emails } } });
    const ids = users.map((u) => u.id);
    await prisma.brokerAccount.deleteMany({ where: { userId: { in: ids } } });
    await prisma.subscription.deleteMany({ where: { userId: { in: ids } } });
    await prisma.plan.deleteMany({ where: { id: { in: planIds } } });
    await prisma.$disconnect();
  });

  it('turns on with a fresh 2FA code and the terms, recording consent and audit; off needs nothing', async () => {
    const c = await customer({ twoFactor: true });
    const acc = await account(c.id);
    const on = await toggle(c.auth, acc.id, {
      enabled: true,
      code: code(c.secret, 1),
      acceptRisk: true,
    });
    expect(on.status).toBe(200);
    expect(on.body.data.autoTradeEnabled).toBe(true);
    const consent = await prisma.consent.findFirst({
      where: { userId: c.id, type: 'AUTO_TRADING' },
    });
    expect(consent?.version).toBeTruthy();

    // The same code cannot be used twice.
    const reused = await toggle(c.auth, acc.id, {
      enabled: true,
      code: code(c.secret, 1),
      acceptRisk: true,
    });
    expect(reused.status).toBe(400);
    expect(reused.body.error.code).toBe('INVALID_TWO_FACTOR_CODE');

    const off = await toggle(c.auth, acc.id, { enabled: false });
    expect(off.status).toBe(200);
    expect(off.body.data.autoTradeEnabled).toBe(false);
    const audit = await prisma.auditLog.findMany({
      where: { actorId: c.id, entityId: acc.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(audit.map((a) => a.action)).toEqual(['AUTO_TRADE_ON', 'AUTO_TRADE_OFF']);
  });

  it('needs 2FA turned on, the terms accepted and a valid code', async () => {
    const no2fa = await customer({ twoFactor: false });
    const acc = await account(no2fa.id);
    const res = await toggle(no2fa.auth, acc.id, {
      enabled: true,
      code: '123456',
      acceptRisk: true,
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('TWO_FACTOR_SETUP_REQUIRED');

    const c = await customer({ twoFactor: true });
    const mine = await account(c.id);
    expect((await toggle(c.auth, mine.id, { enabled: true, code: code(c.secret, 1) })).status).toBe(
      400,
    );
    const wrong = await toggle(c.auth, mine.id, {
      enabled: true,
      code: '000000',
      acceptRisk: true,
    });
    expect(wrong.body.error.code).toBe('INVALID_TWO_FACTOR_CODE');
    const row = await prisma.brokerAccount.findUniqueOrThrow({ where: { id: mine.id } });
    expect(row.autoTradeEnabled).toBe(false);
  });

  it('refuses read-only, real-money, other people’s accounts and plans without auto trading', async () => {
    const c = await customer({ twoFactor: true });
    const body = (n: number) => ({ enabled: true, code: code(c.secret, n), acceptRisk: true });
    const readonly = await account(c.id, { accessType: 'READONLY' });
    expect((await toggle(c.auth, readonly.id, body(1))).status).toBe(409);
    const live = await account(c.id, { isDemo: false });
    expect((await toggle(c.auth, live.id, body(1))).body.error.code).toBe('LIVE_TRADING_DISABLED');

    const other = await customer({ twoFactor: true });
    const theirs = await account(other.id);
    expect((await toggle(c.auth, theirs.id, body(1))).status).toBe(404);

    const basic = await customer({ twoFactor: true, allowAutoTrading: false });
    const basicAcc = await account(basic.id);
    const noPlan = await toggle(basic.auth, basicAcc.id, {
      enabled: true,
      code: code(basic.secret, 1),
      acceptRisk: true,
    });
    expect(noPlan.status).toBe(402);

    const grace = await customer({ twoFactor: true, status: 'GRACE' });
    const graceAcc = await account(grace.id);
    const inGrace = await toggle(grace.auth, graceAcc.id, {
      enabled: true,
      code: code(grace.secret, 1),
      acceptRisk: true,
    });
    expect(inGrace.status).toBe(402);
  });
});
