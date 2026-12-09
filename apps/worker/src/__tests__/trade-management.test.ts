import { FixedClock, LoggerFactory, RecordingJobQueue } from '@app/core';
import { DatabaseClient, type Prisma, type PrismaClient } from '@app/database';
import { NotificationRepository, Notifier } from '@app/notifications';
import { DailyLossGuard, RiskSettingsService, TradingRepository } from '@app/trading';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PositionManager } from '../jobs/trade-management/position-manager.js';
import { TradeCloser } from '../jobs/trade-management/trade-closer.js';
import { TradeManagementRepository } from '../jobs/trade-management/trade-management.repository.js';
import { TradeManager } from '../jobs/trade-management/trade-manager.js';
import { SimBroker } from './sim-broker.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const logger = LoggerFactory.silent();
const clock = new FixedClock('2026-12-09T12:00:00Z');
const SETTLED_AT = new Date('2026-12-09T11:50:00Z');

describe.runIf(Boolean(dbUrl))('trade manager with MySQL', () => {
  let prisma: PrismaClient;
  let broker: SimBroker;
  let manager: TradeManager;
  let symbolId = '';
  let symbolName = '';
  let configId = '';
  let openSignalId = '';
  let expiredSignalId = '';
  const userIds: string[] = [];

  const build = () => {
    const repo = new TradeManagementRepository(prisma);
    const trading = new TradingRepository(prisma);
    return new TradeManager({
      logger,
      clock,
      repo,
      gateway: broker,
      positions: new PositionManager({ logger, clock, repo, gateway: broker }),
      closer: new TradeCloser({
        logger,
        clock,
        repo,
        riskSettings: new RiskSettingsService(trading),
        dailyLoss: new DailyLossGuard(trading, clock, 0),
        notifier: new Notifier(
          logger,
          clock,
          new NotificationRepository(prisma),
          new RecordingJobQueue(),
        ),
        webBaseUrl: 'https://app.example',
      }),
    });
  };

  /** A customer, a demo account on the simulated broker and one trade. */
  const setup = async (trade: Partial<Prisma.TradeUncheckedCreateInput> = {}) => {
    const user = await prisma.user.create({
      data: { email: `tm-${randomUUID()}@example.com`, passwordHash: 'x', status: 'ACTIVE' },
    });
    userIds.push(user.id);
    const providerAccountId = `ma-${randomUUID()}`;
    const account = await prisma.brokerAccount.create({
      data: {
        userId: user.id,
        platform: 'MT5',
        server: 'Exness-MT5Trial8',
        login: String(Math.floor(Math.random() * 1e9)),
        providerAccountId,
        accessType: 'TRADING',
        isDemo: true,
        status: 'CONNECTED',
      },
    });
    const sim = broker.open(providerAccountId);
    const row = await prisma.trade.create({
      data: {
        userId: user.id,
        brokerAccountId: account.id,
        signalId: openSignalId,
        symbolId,
        source: 'AUTO',
        direction: 'BUY',
        orderType: 'MARKET',
        brokerSymbol: `${symbolName}m`,
        brokerOrderId: '7001',
        brokerPositionId: '7001',
        lot: '0.25',
        remainingLot: '0.25',
        requestedEntry: '1.08000',
        filledPrice: '1.08000',
        stopLoss: '1.07800',
        initialStopLoss: '1.07800',
        takeProfit: '1.08600',
        status: 'OPEN',
        idempotencyKey: `tm:${randomUUID()}`,
        createdAt: SETTLED_AT,
        ...trade,
      },
    });
    return { userId: user.id, providerAccountId, sim, trade: row };
  };

  const position = (id: string, clientId: string | null, over: Record<string, string> = {}) => ({
    id,
    symbol: `${symbolName}m`,
    direction: 'BUY' as const,
    volume: '0.25',
    openPrice: '1.08000',
    currentPrice: broker.price.bid,
    stopLoss: '1.07800',
    takeProfit: '1.08600',
    clientId,
    openedAt: new Date('2026-12-09T10:00:00Z'),
    ...over,
  });

  const deal = (
    entry: 'IN' | 'OUT',
    price: string,
    volume: string,
    profit: string,
    reason: 'SL' | 'TP' | null = null,
  ) => ({
    id: randomUUID(),
    entry,
    price,
    volume,
    profit,
    commission: entry === 'IN' ? '-1.00' : '0',
    swap: '0',
    time: new Date(entry === 'IN' ? '2026-12-09T10:00:00Z' : '2026-12-09T11:30:00Z'),
    reason,
  });

  const reload = (id: string) =>
    prisma.trade.findUniqueOrThrow({
      where: { id },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    symbolName = `TM${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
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
          sortOrder: 986,
        },
      })
    ).id;
    configId = (
      await prisma.engineConfig.create({
        data: { style: 'DAY', version: 970_000 + Math.floor(Math.random() * 9_999), params: {} },
      })
    ).id;
    const signal = (status: 'PENDING' | 'EXPIRED', expiresAt: string) =>
      prisma.signal.create({
        data: {
          symbolId,
          engineConfigId: configId,
          style: 'DAY',
          direction: 'BUY',
          status,
          entryLow: '1.0795',
          entryHigh: '1.0805',
          entry: '1.08',
          stopLoss: '1.078',
          takeProfit1: '1.084',
          takeProfitFinal: '1.086',
          riskReward: '3',
          score: 80,
          confluenceCount: 3,
          confluences: [],
          timeframes: { bias: ['D1'], structure: ['H1'], entry: ['M5'] },
          analysisSnapshot: {},
          dedupeKey: `${symbolId}|DAY|${randomUUID()}`,
          expiresAt: new Date(expiresAt),
        },
      });
    openSignalId = (await signal('PENDING', '2026-12-10T00:00:00Z')).id;
    expiredSignalId = (await signal('EXPIRED', '2026-12-09T11:00:00Z')).id;
  });

  beforeEach(() => {
    broker = new SimBroker(`${symbolName}m`);
    broker.move('1.08100', '1.08112');
    manager = build();
  });

  afterAll(async () => {
    await prisma.trade.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.dailyRiskState.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.riskSettings.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.brokerAccount.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.signal.deleteMany({ where: { symbolId } });
    await prisma.engineConfig.deleteMany({ where: { id: configId } });
    await prisma.symbol.deleteMany({ where: { id: symbolId } });
    await prisma.$disconnect();
  });

  it('follows a buy along a price path: nothing before 1:2, then 50% closed and SL to entry + spread once', async () => {
    const c = await setup();
    c.sim.positions.push(position('7001', c.trade.id));

    for (const bid of ['1.08100', '1.08300', '1.08399']) {
      broker.move(bid, (Number(bid) + 0.00012).toFixed(5));
      await manager.sweep();
    }
    expect(broker.actions).toEqual([]);

    broker.move('1.08410', '1.08422');
    await manager.sweep();
    await manager.sweep(); // repeated check: nothing more
    broker.move('1.08350', '1.08362'); // back below 1:2: still nothing to redo
    await manager.sweep();

    expect(broker.actions).toEqual(['close 7001 0.12', 'sl 7001 1.08012 tp 1.08600']);
    expect(c.sim.positions[0]).toMatchObject({ volume: '0.13', stopLoss: '1.08012' });
    const t = await reload(c.trade.id);
    expect(t).toMatchObject({ status: 'PARTIALLY_CLOSED' });
    expect(t.remainingLot.toFixed(2)).toBe('0.13');
    expect(t.stopLoss.toFixed(5)).toBe('1.08012');
    expect(t.initialStopLoss?.toFixed(5)).toBe('1.07800');
    expect(t.tp1HitAt).not.toBeNull();
    expect(t.breakevenAt).not.toBeNull();
    expect(t.events.map((e) => e.type)).toEqual(['PARTIAL_CLOSE', 'MOVED_TO_BREAKEVEN']);
  });

  it('never closes twice when two sweeps run at once', async () => {
    const c = await setup();
    c.sim.positions.push(position('7001', c.trade.id));
    broker.move('1.08450', '1.08462');
    broker.delayMs = 50;
    await Promise.all([manager.sweep(), build().sweep()]);
    expect(broker.actions.filter((a) => a.startsWith('close'))).toEqual(['close 7001 0.12']);
    expect(c.sim.positions[0]?.volume).toBe('0.13');
  });

  it('retries a refused partial close on the next sweep', async () => {
    const c = await setup();
    c.sim.positions.push(position('7001', c.trade.id));
    broker.move('1.08450', '1.08462');
    broker.refusePartials = 1;
    await manager.sweep();
    let t = await reload(c.trade.id);
    expect(t.status).toBe('OPEN');
    expect(t.events.map((e) => e.type)).toEqual(['ERROR', 'MOVED_TO_BREAKEVEN']);

    broker.move('1.08300', '1.08312'); // TP1 was reached: the close still happens below 1:2
    await manager.sweep();
    t = await reload(c.trade.id);
    expect(t.status).toBe('PARTIALLY_CLOSED');
    expect(broker.actions.filter((a) => a.startsWith('close'))).toEqual([
      'close 7001 0.12',
      'close 7001 0.12',
    ]);
  });

  it('moves only the SL for a lot below 2 x min lot', async () => {
    const c = await setup({ lot: '0.01', remainingLot: '0.01' });
    c.sim.positions.push(position('7001', c.trade.id, { volume: '0.01' }));
    broker.move('1.08450', '1.08462');
    await manager.sweep();
    expect(broker.actions).toEqual(['sl 7001 1.08012 tp 1.08600']);
    const t = await reload(c.trade.id);
    expect(t.status).toBe('OPEN');
    expect(t.events[0]?.payload).toMatchObject({ partialSkipped: true });
  });

  it('records a stop-loss close once, adds it to the daily loss and halts auto trading at the limit', async () => {
    const c = await setup();
    // Gone from the terminal; the deals show the stop loss: -34 + -1 commission = -35 (limit 3% of 1000).
    c.sim.balance = '965';
    c.sim.deals.set('7001', [
      deal('IN', '1.08000', '0.25', '0'),
      deal('OUT', '1.07800', '0.25', '-34.00', 'SL'),
    ]);

    const first = await manager.sweep();
    await manager.sweep();
    expect(first.closed).toBeGreaterThanOrEqual(1);
    const t = await reload(c.trade.id);
    expect(t.status).toBe('CLOSED');
    expect(t.closePrice?.toFixed(5)).toBe('1.07800');
    expect(t.profit?.toFixed(2)).toBe('-34.00');
    expect(t.commission?.toFixed(2)).toBe('-1.00');
    expect(t.remainingLot.toFixed(2)).toBe('0.00');
    expect(t.events.map((e) => e.type)).toEqual(['CLOSED_SL']);

    const day = await prisma.dailyRiskState.findFirstOrThrow({ where: { userId: c.userId } });
    expect(day.startingBalance.toFixed(2)).toBe('1000.00');
    expect(day.realizedPnl.toFixed(2)).toBe('-35.00');
    expect(day.haltedAt).not.toBeNull();
    const alerts = await prisma.notification.findMany({
      where: { userId: c.userId, channel: 'IN_APP' },
      orderBy: { createdAt: 'asc' },
    });
    expect(alerts.map((a) => a.type).sort()).toEqual(['RISK_HALT', 'TRADE_CLOSED']);
    expect(alerts.find((a) => a.type === 'TRADE_CLOSED')?.body).toContain('-35.00 USD');
  });

  it('waits for the exit deal before closing, and classifies a close without a reason by price', async () => {
    const c = await setup();
    c.sim.deals.set('7001', [deal('IN', '1.08000', '0.25', '0')]);
    await manager.sweep();
    expect((await reload(c.trade.id)).status).toBe('OPEN');

    c.sim.deals.get('7001')?.push(deal('OUT', '1.08598', '0.25', '149.50'));
    await manager.sweep();
    const t = await reload(c.trade.id);
    expect(t.status).toBe('CLOSED');
    expect(t.events.map((e) => e.type)).toEqual(['CLOSED_TP']);
  });

  it('fills a pending order when its position appears, then manages it', async () => {
    const c = await setup({
      orderType: 'LIMIT',
      status: 'PENDING',
      brokerPositionId: null,
      filledPrice: null,
    });
    c.sim.positions.push(position('7001', c.trade.id, { openPrice: '1.07995' }));
    await manager.sweep();
    const t = await reload(c.trade.id);
    expect(t).toMatchObject({ status: 'OPEN', brokerPositionId: '7001' });
    expect(t.filledPrice?.toFixed(5)).toBe('1.07995');
    expect(t.events.map((e) => e.type)).toEqual(['ORDER_FILLED']);
  });

  it('cancels a pending auto order whose signal is over, but leaves manual orders alone', async () => {
    const auto = await setup({
      status: 'PENDING',
      orderType: 'LIMIT',
      signalId: expiredSignalId,
      brokerPositionId: null,
    });
    auto.sim.orders.push({ id: '7001', symbol: `${symbolName}m`, clientId: auto.trade.id });
    const manual = await setup({
      status: 'PENDING',
      orderType: 'LIMIT',
      source: 'MANUAL',
      signalId: expiredSignalId,
      brokerPositionId: null,
    });
    manual.sim.orders.push({ id: '7001', symbol: `${symbolName}m`, clientId: manual.trade.id });

    await manager.sweep();
    expect(broker.actions).toEqual(['cancel 7001']);
    expect(auto.sim.orders).toEqual([]);
    expect((await reload(auto.trade.id)).status).toBe('CANCELLED');
    expect((await reload(manual.trade.id)).status).toBe('PENDING');
  });

  it('marks a pending order that vanished without deals as cancelled', async () => {
    const c = await setup({ status: 'PENDING', orderType: 'LIMIT', brokerPositionId: null });
    await manager.sweep();
    const t = await reload(c.trade.id);
    expect(t.status).toBe('CANCELLED');
    expect(t.events.map((e) => e.type)).toEqual(['ORDER_CANCELLED']);
  });

  it('adopts an unconfirmed order the broker did open (found by our client id)', async () => {
    const c = await setup({
      status: 'FAILED',
      brokerOrderId: null,
      brokerPositionId: null,
      filledPrice: null,
      errorMessage: 'unclear answer',
    });
    c.sim.positions.push(position('8123', c.trade.id));
    await manager.sweep();
    const t = await reload(c.trade.id);
    expect(t).toMatchObject({ status: 'OPEN', brokerPositionId: '8123', errorMessage: null });
    expect(t.events.map((e) => e.type)).toEqual(['ORDER_FILLED']);
  });
});
