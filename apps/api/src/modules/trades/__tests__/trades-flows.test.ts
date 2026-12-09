import 'reflect-metadata';
import { BrokerTradeRejectedError } from '@app/broker-gateway';
import { ExternalServiceError, RecordingMailer } from '@app/core';
import { DatabaseClient, Prisma, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeBroker } from '../../../__tests__/fake-broker.js';
import { buildTestApp } from '../../../__tests__/test-app.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';
const SERVER = 'Exness-MT5Trial8';

describe('trades without a session', () => {
  it('needs sign-in', async () => {
    expect((await request(buildTestApp()).get('/api/v1/trades')).status).toBe(401);
  });
});

describe.runIf(Boolean(dbUrl))('manual trades with MySQL', () => {
  let prisma: PrismaClient;
  let broker: FakeBroker;
  let app: Express;
  let symbolId = '';
  let symbolName = '';
  let configId = '';
  let signalId = '';
  let planId = '';
  const emails: string[] = [];
  let customer: { id: string; auth: Record<string, string> };

  const signup = async () => {
    const email = `trades-${randomUUID()}@example.com`;
    emails.push(email);
    await request(app).post('/api/v1/auth/register').send({
      email,
      password: PASSWORD,
      country: 'BD',
      acceptTerms: true,
      acceptRiskDisclosure: true,
      acceptPrivacyPolicy: true,
    });
    const user = await prisma.user.update({ where: { email }, data: { status: 'ACTIVE' } });
    const login = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    return {
      id: user.id,
      auth: { Authorization: `Bearer ${String(login.body.data.accessToken)}` },
    };
  };
  const account = async (
    userId: string,
    over: Partial<Prisma.BrokerAccountUncheckedCreateInput> = {},
  ) =>
    prisma.brokerAccount.create({
      data: {
        userId,
        platform: 'MT5',
        server: SERVER,
        login: String(Math.floor(Math.random() * 1e9)),
        providerAccountId: `ma-${randomUUID()}`,
        accessType: 'TRADING',
        isDemo: true,
        status: 'CONNECTED',
        ...over,
      },
    });
  const ticket = (accountId: string, over: Record<string, unknown> = {}) => ({
    brokerAccountId: accountId,
    signalId,
    symbolId,
    direction: 'BUY',
    orderType: 'LIMIT',
    lot: '0.06',
    entry: '1.0805',
    stopLoss: '1.079',
    takeProfit: '1.085',
    idempotencyKey: randomUUID(),
    ...over,
  });

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    broker = new FakeBroker();
    app = buildTestApp({ prisma, mailer: new RecordingMailer(), brokerGateway: broker });
    symbolName = `TR${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    symbolId = (
      await prisma.symbol.create({
        data: {
          name: symbolName,
          assetClass: 'FX',
          digits: 5,
          pipSize: '0.0001',
          contractSize: '100000',
          feedSymbol: `${symbolName}m`,
          isActive: false,
          sortOrder: 985,
          maps: { create: { brokerServer: SERVER, brokerSymbol: `${symbolName}m` } },
        },
      })
    ).id;
    configId = (
      await prisma.engineConfig.create({
        data: { style: 'DAY', version: 970_000 + Math.floor(Math.random() * 9_999), params: {} },
      })
    ).id;
    signalId = (
      await prisma.signal.create({
        data: {
          symbolId,
          engineConfigId: configId,
          style: 'DAY',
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
          confluences: [],
          timeframes: { bias: ['D1'], structure: ['H1'], entry: ['M5'] },
          analysisSnapshot: {},
          dedupeKey: `${symbolId}|DAY|${randomUUID()}`,
          expiresAt: new Date('2026-12-10T00:00:00Z'),
        },
      })
    ).id;
    planId = (
      await prisma.plan.create({
        data: {
          code: `TR_${randomUUID().slice(0, 8).toUpperCase()}`,
          name: 'Trades test',
          priceUsd: new Prisma.Decimal('49.00'),
          maxSymbols: 5,
          allowedStyles: ['DAY'],
          sortOrder: 985,
        },
      })
    ).id;
    customer = await signup();
    await prisma.subscription.create({
      data: { userId: customer.id, planId, status: 'ACTIVE' },
    });
    await prisma.userSymbol.create({
      data: { userId: customer.id, symbolId, styles: ['DAY'] },
    });
  });

  beforeEach(() => {
    broker.orders.length = 0;
    broker.nextOrder = [];
    broker.prices = { [`${symbolName}m`]: { bid: '1.08190', ask: '1.08200' } };
    broker.specs = {
      [`${symbolName}m`]: {
        symbol: `${symbolName}m`,
        digits: 5,
        tickSize: '0.00001',
        contractSize: '100000',
        minVolume: '0.01',
        maxVolume: '100',
        volumeStep: '0.01',
        profitCurrency: 'USD',
      },
    };
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { email: { in: emails } } });
    const ids = users.map((u) => u.id);
    await prisma.trade.deleteMany({ where: { userId: { in: ids } } });
    await prisma.brokerAccount.deleteMany({ where: { userId: { in: ids } } });
    await prisma.riskSettings.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userSymbol.deleteMany({ where: { userId: { in: ids } } });
    await prisma.subscription.deleteMany({ where: { userId: { in: ids } } });
    await prisma.plan.deleteMany({ where: { id: planId } });
    await prisma.signal.deleteMany({ where: { symbolId } });
    await prisma.engineConfig.deleteMany({ where: { id: configId } });
    await prisma.symbol.deleteMany({ where: { id: symbolId } });
    await prisma.$disconnect();
  });

  it('pre-fills the ticket: LIMIT above the entry, lot from 1% risk rounded down', async () => {
    const acc = await account(customer.id);
    const res = await request(app)
      .get('/api/v1/trades/preview')
      .query({ signalId, brokerAccountId: acc.id })
      .set(customer.auth);
    expect(res.status).toBe(200);
    // $10 risk over 15 pips × $10/pip = 0.0666 lot → 0.06 (risk $9.00)
    expect(res.body.data).toMatchObject({
      symbol: symbolName,
      brokerSymbol: `${symbolName}m`,
      direction: 'BUY',
      orderType: 'LIMIT',
      entry: '1.0805',
      stopLoss: '1.079',
      takeProfit: '1.085',
      lot: '0.06',
      lotUnavailable: null,
      riskPercent: '1.00',
      riskAmount: '9.00',
      currency: 'USD',
      lotRules: { minLot: '0.01', maxLot: '100', lotStep: '0.01' },
    });
  });

  it('suggests MARKET once price reached the entry, sizing from the live price', async () => {
    const acc = await account(customer.id);
    broker.prices[`${symbolName}m`] = { bid: '1.07990', ask: '1.08000' };
    const res = await request(app)
      .get('/api/v1/trades/preview')
      .query({ signalId, brokerAccountId: acc.id })
      .set(customer.auth);
    expect(res.body.data).toMatchObject({ orderType: 'MARKET', entry: '1.08', lot: '0.10' });
  });

  it('places once per idempotency key and stores the broker ids', async () => {
    const acc = await account(customer.id);
    const body = ticket(acc.id);
    const first = await request(app).post('/api/v1/trades').set(customer.auth).send(body);
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({
      status: 'PENDING',
      source: 'MANUAL',
      orderType: 'LIMIT',
      lot: '0.06',
      brokerSymbol: `${symbolName}m`,
    });
    expect(broker.orders).toHaveLength(1);
    expect(broker.orders[0]).toEqual({
      account: acc.providerAccountId,
      order: {
        clientId: first.body.data.id,
        symbol: `${symbolName}m`,
        direction: 'BUY',
        orderType: 'LIMIT',
        volume: '0.06',
        openPrice: '1.0805',
        stopLoss: '1.079',
        takeProfit: '1.085',
      },
    });

    const again = await request(app).post('/api/v1/trades').set(customer.auth).send(body);
    expect(again.status).toBe(200);
    expect(again.body.data.id).toBe(first.body.data.id);
    expect(broker.orders).toHaveLength(1);

    const stored = await prisma.trade.findUniqueOrThrow({
      where: { id: String(first.body.data.id) },
      include: { events: true },
    });
    expect(stored.brokerOrderId).toBe('1001');
    expect(stored.events.map((e) => e.type)).toEqual(['ORDER_PLACED']);
  });

  it('a market order is OPEN with fill events', async () => {
    const acc = await account(customer.id);
    const res = await request(app)
      .post('/api/v1/trades')
      .set(customer.auth)
      .send(ticket(acc.id, { orderType: 'MARKET', lot: '0.10' }));
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('OPEN');
    expect(res.body.data.openedAt).not.toBeNull();
    expect(broker.orders[0]?.order).not.toHaveProperty('openPrice');
  });

  it('refuses a lot the broker does not allow, before sending anything', async () => {
    const acc = await account(customer.id);
    const res = await request(app)
      .post('/api/v1/trades')
      .set(customer.auth)
      .send(ticket(acc.id, { lot: '0.005' }));
    expect(res.status).toBe(400);
    const offStep = await request(app)
      .post('/api/v1/trades')
      .set(customer.auth)
      .send(ticket(acc.id, { lot: '200' }));
    expect(offStep.status).toBe(400);
    expect(broker.orders).toHaveLength(0);
  });

  it('stores a broker rejection as REJECTED', async () => {
    const acc = await account(customer.id);
    broker.nextOrder = [new BrokerTradeRejectedError(10019, 'TRADE_RETCODE_NO_MONEY', 'No money')];
    const body = ticket(acc.id);
    const res = await request(app).post('/api/v1/trades').set(customer.auth).send(body);
    expect(res.status).toBe(422);
    const trade = await prisma.trade.findUniqueOrThrow({
      where: { idempotencyKey: body.idempotencyKey },
    });
    expect(trade.status).toBe('REJECTED');
    expect(trade.errorMessage).toContain('No money');
  });

  it('an unclear broker answer is FAILED and never resent on retry', async () => {
    const acc = await account(customer.id);
    broker.nextOrder = [new ExternalServiceError('MetaApi', 'timeout')];
    const body = ticket(acc.id);
    const res = await request(app).post('/api/v1/trades').set(customer.auth).send(body);
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('TRADE_UNCONFIRMED');
    const retry = await request(app).post('/api/v1/trades').set(customer.auth).send(body);
    expect(retry.status).toBe(200);
    expect(retry.body.data.status).toBe('FAILED');
    expect(broker.orders).toHaveLength(1);
  });

  it('blocks real-money and read-only accounts', async () => {
    const live = await account(customer.id, { isDemo: false });
    const res = await request(app).post('/api/v1/trades').set(customer.auth).send(ticket(live.id));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('LIVE_TRADING_DISABLED');
    const readonly = await account(customer.id, { accessType: 'READONLY' });
    const ro = await request(app)
      .post('/api/v1/trades')
      .set(customer.auth)
      .send(ticket(readonly.id));
    expect(ro.status).toBe(409);
    expect(broker.orders).toHaveLength(0);
  });

  it('others cannot use the signal, the account or see the trades', async () => {
    const acc = await account(customer.id);
    const placed = await request(app)
      .post('/api/v1/trades')
      .set(customer.auth)
      .send(ticket(acc.id));
    const stranger = await signup();
    const own = await account(stranger.id);
    const viaSignal = await request(app)
      .post('/api/v1/trades')
      .set(stranger.auth)
      .send(ticket(own.id));
    expect(viaSignal.status).toBe(404);
    const viaAccount = await request(app)
      .get('/api/v1/trades/preview')
      .query({ signalId, brokerAccountId: acc.id })
      .set(stranger.auth);
    expect(viaAccount.status).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/trades/${String(placed.body.data.id)}`)
          .set(stranger.auth)
      ).status,
    ).toBe(404);

    const list = await request(app).get('/api/v1/trades').set(customer.auth);
    expect(list.status).toBe(200);
    expect(list.body.data.length).toBeGreaterThan(0);
    expect(list.body.meta.total).toBe(list.body.data.length);
    const mine = await request(app)
      .get(`/api/v1/trades/${String(placed.body.data.id)}`)
      .set(customer.auth);
    expect(mine.body.data.id).toBe(placed.body.data.id);
  });
});
