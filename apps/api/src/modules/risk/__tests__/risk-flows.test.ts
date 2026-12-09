import 'reflect-metadata';
import { RecordingMailer } from '@app/core';
import { DatabaseClient, type PrismaClient } from '@app/database';
import { KILL_SWITCH_KEY } from '@app/trading';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';

describe('risk without a session', () => {
  it('needs sign-in', async () => {
    const app = buildTestApp();
    expect((await request(app).get('/api/v1/risk')).status).toBe(401);
    expect((await request(app).put('/api/v1/risk/kill-switch').send({ halted: true })).status).toBe(
      401,
    );
  });
});

describe.runIf(Boolean(dbUrl))('risk with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  let customer: { id: string; auth: Record<string, string> };
  let admin: { id: string; auth: Record<string, string> };
  let savedKill: { value: unknown } | null = null;

  const signup = async (role: 'CUSTOMER' | 'ADMIN') => {
    const email = `risk-${randomUUID()}@example.com`;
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
    return {
      id: user.id,
      auth: { Authorization: `Bearer ${String(login.body.data.accessToken)}` },
    };
  };

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    app = buildTestApp({ prisma, mailer: new RecordingMailer() });
    savedKill = await prisma.appSetting.findUnique({
      where: { key: KILL_SWITCH_KEY },
      select: { value: true },
    });
    customer = await signup('CUSTOMER');
    admin = await signup('ADMIN');
  });

  afterAll(async () => {
    await prisma.riskSettings.deleteMany({ where: { userId: { in: [customer.id, admin.id] } } });
    await prisma.dailyRiskState.deleteMany({
      where: { userId: { in: [customer.id, admin.id] } },
    });
    if (savedKill === null) {
      await prisma.appSetting.deleteMany({ where: { key: KILL_SWITCH_KEY } });
    } else {
      await prisma.appSetting.update({
        where: { key: KILL_SWITCH_KEY },
        data: { value: savedKill.value ?? false },
      });
    }
    await prisma.$disconnect();
  });

  it('shows defaults until saved, then the saved settings', async () => {
    const first = await request(app).get('/api/v1/risk').set(customer.auth);
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({
      settings: { riskPercent: '1.00', dailyLossLimitPct: '3.00', autoTradeStyles: [] },
      today: null,
    });

    const saved = await request(app)
      .put('/api/v1/risk/settings')
      .set(customer.auth)
      .send({
        riskPercent: '0.5',
        dailyLossLimitPct: '4',
        maxOpenTrades: 2,
        autoTradeStyles: ['DAY', 'DAY', 'SWING'],
        maxSpreadPoints: 30,
      });
    expect(saved.status).toBe(200);
    expect(saved.body.data.settings).toEqual({
      riskPercent: '0.50',
      dailyLossLimitPct: '4.00',
      maxOpenTrades: 2,
      autoTradeStyles: ['DAY', 'SWING'],
      maxSpreadPoints: 30,
    });
    const again = await request(app).get('/api/v1/risk').set(customer.auth);
    expect(again.body.data.settings.riskPercent).toBe('0.50');
  });

  it('rejects risk outside the allowed range', async () => {
    const res = await request(app).put('/api/v1/risk/settings').set(customer.auth).send({
      riskPercent: '25',
      dailyLossLimitPct: '3',
      maxOpenTrades: 3,
      autoTradeStyles: [],
    });
    expect(res.status).toBe(400);
  });

  it('only admins use the kill switch; customers see it paused', async () => {
    const denied = await request(app)
      .put('/api/v1/risk/kill-switch')
      .set(customer.auth)
      .send({ halted: true });
    expect(denied.status).toBe(403);

    const on = await request(app)
      .put('/api/v1/risk/kill-switch')
      .set(admin.auth)
      .send({ halted: true, reason: 'Broker outage' });
    expect(on.status).toBe(200);
    expect(on.body.data).toMatchObject({ halted: true, reason: 'Broker outage', by: admin.id });
    const state = await request(app).get('/api/v1/risk/kill-switch').set(admin.auth);
    expect(state.body.data).toMatchObject({ halted: true, by: admin.id });
    const seen = await request(app).get('/api/v1/risk').set(customer.auth);
    expect(seen.body.data.autoTradingPaused).toBe(true);

    await request(app).put('/api/v1/risk/kill-switch').set(admin.auth).send({ halted: false });
    const after = await request(app).get('/api/v1/risk').set(customer.auth);
    expect(after.body.data.autoTradingPaused).toBe(false);
  });
});
