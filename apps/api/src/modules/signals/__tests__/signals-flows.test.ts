import 'reflect-metadata';
import { FixedClock, RecordingMailer } from '@app/core';
import { DatabaseClient, Prisma, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';

describe('signals without a session', () => {
  it('needs sign-in', async () => {
    expect((await request(buildTestApp()).get('/api/v1/signals')).status).toBe(401);
  });
});

describe.runIf(Boolean(dbUrl))('signals with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  const clock = new FixedClock('2026-12-09T12:00:00Z');
  const planIds: string[] = [];
  const symbolIds: string[] = [];
  const emails: string[] = [];
  let configId = '';

  const signup = async (role: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER') => {
    const email = `signals-${randomUUID()}@example.com`;
    emails.push(email);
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
  const subscribe = async (userId: string, allowedStyles: string[]) => {
    const p = await prisma.plan.create({
      data: {
        code: `SG_${randomUUID().slice(0, 8).toUpperCase()}`,
        name: 'Signals test',
        priceUsd: new Prisma.Decimal('49.00'),
        maxSymbols: 5,
        allowedStyles,
        sortOrder: 975,
      },
    });
    planIds.push(p.id);
    await prisma.subscription.create({ data: { userId, planId: p.id, status: 'ACTIVE' } });
  };
  const signal = async (
    symbolId: string,
    style: 'DAY' | 'SWING',
    over: Partial<Prisma.SignalUncheckedCreateInput> = {},
  ) =>
    prisma.signal.create({
      data: {
        symbolId,
        engineConfigId: configId,
        style,
        direction: 'BUY',
        entryLow: '1.08',
        entryHigh: '1.081',
        entry: '1.0805',
        stopLoss: '1.079',
        takeProfit1: '1.0835',
        takeProfitFinal: '1.085',
        riskReward: '3',
        score: 80,
        confluenceCount: 3,
        confluences: [{ code: 'POI', label: 'H4 order block', timeframe: 'H4' }],
        timeframes: { bias: ['D1'], structure: ['H1'], entry: ['M15', 'M5'] },
        analysisSnapshot: {
          scenario: {
            poiTimeframe: 'H4',
            poi: { kind: 'ORDER_BLOCK', top: '1.0812', bottom: '1.0795' },
            entryTimeframe: 'M5',
            target: { source: 'liquidity', timeframe: 'H1', price: '1.0851' },
          },
        },
        dedupeKey: `${symbolId}|${style}|${randomUUID()}`,
        expiresAt: new Date('2026-12-10T00:00:00Z'),
        createdAt: new Date('2026-12-09T11:00:00Z'),
        ...over,
      },
    });

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    app = buildTestApp({ prisma, mailer: new RecordingMailer(), clock });
    for (let i = 0; i < 2; i++) {
      const name = `SG${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
      const s = await prisma.symbol.create({
        data: {
          name,
          assetClass: 'FX',
          digits: 5,
          pipSize: '0.0001',
          contractSize: '100000',
          feedSymbol: `${name}m`,
          sortOrder: 975 + i,
        },
      });
      symbolIds.push(s.id);
    }
    const config = await prisma.engineConfig.create({
      data: { style: 'DAY', version: 990_000 + Math.floor(Math.random() * 9_999), params: {} },
    });
    configId = config.id;
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { email: { in: emails } } });
    const ids = users.map((u) => u.id);
    await prisma.userSymbol.deleteMany({ where: { userId: { in: ids } } });
    await prisma.subscription.deleteMany({ where: { userId: { in: ids } } });
    await prisma.plan.deleteMany({ where: { id: { in: planIds } } });
    await prisma.candle.deleteMany({ where: { symbolId: { in: symbolIds } } });
    await prisma.signal.deleteMany({ where: { symbolId: { in: symbolIds } } });
    await prisma.engineConfig.deleteMany({ where: { id: configId } });
    await prisma.symbol.deleteMany({ where: { id: { in: symbolIds } } });
    await prisma.$disconnect();
  });

  it('customers see only signals on their entitled pairs and styles', async () => {
    const [eur, gbp] = symbolIds as [string, string];
    const followed = await signal(eur, 'DAY');
    const otherStyle = await signal(eur, 'SWING');
    const otherPair = await signal(gbp, 'DAY');

    const nobody = await signup();
    const empty = await request(app).get('/api/v1/signals').set(nobody.auth);
    expect(empty.status).toBe(200);
    expect(empty.body.data).toEqual([]);

    const customer = await signup();
    await subscribe(customer.id, ['DAY', 'SWING']);
    await request(app)
      .put('/api/v1/me/symbols')
      .set(customer.auth)
      .send({ symbols: [{ symbolId: eur, styles: ['DAY'] }] })
      .expect(200);

    const list = await request(app).get('/api/v1/signals').set(customer.auth);
    expect(list.status).toBe(200);
    expect(list.body.data.map((s: { id: string }) => s.id)).toEqual([followed.id]);
    expect(list.body.data[0]).toMatchObject({ entry: '1.08050', riskReward: '3.00' });

    const detail = await request(app).get(`/api/v1/signals/${followed.id}`).set(customer.auth);
    expect(detail.status).toBe(200);
    expect(detail.body.data).toMatchObject({
      chartTimeframe: 'M5',
      confluences: [{ code: 'POI', label: 'H4 order block', timeframe: 'H4' }],
      overlays: {
        poi: { kind: 'ORDER_BLOCK', timeframe: 'H4', top: '1.08120', bottom: '1.07950' },
        target: { source: 'liquidity', timeframe: 'H1', price: '1.08510' },
      },
    });
    for (const hidden of [otherStyle.id, otherPair.id]) {
      expect((await request(app).get(`/api/v1/signals/${hidden}`).set(customer.auth)).status).toBe(
        404,
      );
    }

    const admin = await signup('ADMIN');
    const all = await request(app)
      .get('/api/v1/signals')
      .query({ symbolId: eur, pageSize: 50 })
      .set(admin.auth);
    expect(all.body.data.map((s: { id: string }) => s.id).sort()).toEqual(
      [followed.id, otherStyle.id].sort(),
    );
  });

  it('serves entry-timeframe candles around the signal and results stats', async () => {
    const gbp = symbolIds[1] ?? '';
    const customer = await signup();
    await subscribe(customer.id, ['SWING']);
    await request(app)
      .put('/api/v1/me/symbols')
      .set(customer.auth)
      .send({ symbols: [{ symbolId: gbp, styles: ['SWING'] }] })
      .expect(200);
    const win = await signal(gbp, 'SWING', {
      status: 'TP_HIT',
      resultR: '3.5',
      closedAt: new Date('2026-12-09T11:30:00Z'),
    });
    await signal(gbp, 'SWING', { status: 'SL_HIT', resultR: '-1' });
    await signal(gbp, 'SWING', { status: 'PENDING' });

    const bar = (minute: number) => ({
      symbolId: gbp,
      timeframe: 'M5' as const,
      time: new Date(Date.UTC(2026, 11, 9, 10, minute)),
      open: '1.27',
      high: '1.2712',
      low: '1.2695',
      close: '1.2705',
      volume: 10,
    });
    await prisma.candle.createMany({
      data: [bar(0), bar(5), bar(10), { ...bar(15), timeframe: 'H1' as const }],
    });
    const candles = await request(app).get(`/api/v1/signals/${win.id}/candles`).set(customer.auth);
    expect(candles.status).toBe(200);
    expect(candles.body.data).toEqual(
      [0, 5, 10].map((m) => ({
        time: Date.UTC(2026, 11, 9, 10, m) / 1000,
        open: '1.27000',
        high: '1.27120',
        low: '1.26950',
        close: '1.27050',
      })),
    );

    const stats = await request(app).get('/api/v1/signals/stats').set(customer.auth);
    expect(stats.body.data).toEqual({
      total: 3,
      open: 1,
      closed: 2,
      wins: 1,
      losses: 1,
      breakeven: 0,
      winRate: '50.0',
      totalR: '2.50',
      averageR: '1.25',
    });
  });
});
