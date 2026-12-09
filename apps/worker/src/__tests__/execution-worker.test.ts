import type {
  BrokerAccountInfo,
  BrokerPrice,
  BrokerSymbolSpec,
  IBrokerGateway,
  PlaceOrderRequest,
  PlaceOrderResult,
} from '@app/broker-gateway';
import { EntitlementService, UserSymbolRepository } from '@app/billing';
import {
  ExternalServiceError,
  FixedClock,
  LoggerFactory,
  QUEUE_NAMES,
  RecordingJobQueue,
} from '@app/core';
import { DatabaseClient, Prisma, type PrismaClient } from '@app/database';
import { NotificationRepository, Notifier } from '@app/notifications';
import {
  DailyLossGuard,
  KILL_SWITCH_KEY,
  KillSwitch,
  OrderPlacer,
  RiskGate,
  RiskSettingsService,
  TradePlanner,
  TradeStore,
  TradingRepository,
} from '@app/trading';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AutoTrader } from '../jobs/execution/auto-trader.js';
import { ExecutionRepository } from '../jobs/execution/execution.repository.js';
import { AutoTradeScheduler } from '../jobs/execution/execution.worker.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const logger = LoggerFactory.silent();
const clock = new FixedClock('2026-12-09T12:00:00Z');
const SERVER = 'Exness-MT5Trial8';

/** MetaApi stand-in for one symbol; records orders. */
class FakeGateway implements IBrokerGateway {
  readonly provider = 'METAAPI' as const;
  readonly orders: { account: string; order: PlaceOrderRequest }[] = [];
  price = { bid: '1.08190', ask: '1.08200' };
  nextOrder: (PlaceOrderResult | Error)[] = [];
  /** Delays orders so concurrent jobs overlap. */
  delayMs = 0;
  constructor(private readonly symbol: string) {}

  getAccountInfo(): Promise<BrokerAccountInfo> {
    return Promise.resolve({
      broker: 'Exness',
      server: SERVER,
      currency: 'USD',
      balance: '1000',
      equity: '1000',
      margin: '0',
      freeMargin: '1000',
      leverage: 200,
      tradeAllowed: true,
      type: 'ACCOUNT_TRADE_MODE_DEMO',
    });
  }
  getSymbolSpec(): Promise<BrokerSymbolSpec> {
    return Promise.resolve({
      symbol: this.symbol,
      digits: 5,
      tickSize: '0.00001',
      contractSize: '100000',
      minVolume: '0.01',
      maxVolume: '100',
      volumeStep: '0.01',
      profitCurrency: 'USD',
    });
  }
  getPrice(_a: string, symbol: string): Promise<BrokerPrice> {
    return Promise.resolve({ symbol, ...this.price, time: clock.now() });
  }
  async placeOrder(account: string, order: PlaceOrderRequest): Promise<PlaceOrderResult> {
    this.orders.push({ account, order });
    if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));
    const next = this.nextOrder.shift() ?? {
      retcode: 10008,
      orderId: String(5000 + this.orders.length),
      positionId: null,
    };
    if (next instanceof Error) throw next;
    return next;
  }
  getPositions(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  getOrders(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  getDealsByPosition(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  modifyPosition(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  closePositionPartially(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  cancelOrder(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  provisionAccount(): Promise<never> {
    return Promise.reject(new Error('unused'));
  }
  deployAccount(): Promise<never> {
    return Promise.reject(new Error('unused'));
  }
  undeployAccount(): Promise<never> {
    return Promise.reject(new Error('unused'));
  }
  removeAccount(): Promise<never> {
    return Promise.reject(new Error('unused'));
  }
  getAccountStatus(): Promise<never> {
    return Promise.reject(new Error('unused'));
  }
  getCandles(): Promise<never> {
    return Promise.reject(new Error('unused'));
  }
}

describe.runIf(Boolean(dbUrl))('auto trading with MySQL', () => {
  let prisma: PrismaClient;
  let gateway: FakeGateway;
  let trader: AutoTrader;
  let symbolId = '';
  let symbolName = '';
  let configId = '';
  let signalId = '';
  let planId = '';
  let savedKill: { value: unknown } | null = null;
  const userIds: string[] = [];

  const build = (allowLiveTrading = false) => {
    const trading = new TradingRepository(prisma);
    const trades = new TradeStore(prisma);
    return new AutoTrader({
      logger,
      clock,
      repo: new ExecutionRepository(prisma),
      entitlements: new EntitlementService(new UserSymbolRepository(prisma)),
      riskSettings: new RiskSettingsService(trading),
      riskGate: new RiskGate(
        new KillSwitch(logger, clock, trading),
        new DailyLossGuard(trading, clock, 0),
      ),
      planner: new TradePlanner(),
      placer: new OrderPlacer(logger, clock, trades),
      trades,
      notifier: new Notifier(
        logger,
        clock,
        new NotificationRepository(prisma),
        new RecordingJobQueue(),
      ),
      gateway,
      allowLiveTrading,
      webBaseUrl: 'https://app.example',
    });
  };

  /** An entitled customer with one auto-trading demo account. */
  const customer = async (
    opts: {
      styles?: string[];
      status?: 'ACTIVE' | 'GRACE';
      account?: Partial<Prisma.BrokerAccountUncheckedCreateInput>;
      maxSpreadPoints?: number;
    } = {},
  ) => {
    const user = await prisma.user.create({
      data: {
        email: `exec-${randomUUID()}@example.com`,
        passwordHash: 'x',
        status: 'ACTIVE',
        twoFactorEnabled: true,
      },
    });
    userIds.push(user.id);
    await prisma.subscription.create({
      data: { userId: user.id, planId, status: opts.status ?? 'ACTIVE' },
    });
    await prisma.userSymbol.create({ data: { userId: user.id, symbolId, styles: ['DAY'] } });
    await prisma.riskSettings.create({
      data: {
        userId: user.id,
        riskPercent: '1.00',
        dailyLossLimitPct: '3.00',
        maxOpenTrades: 3,
        autoTradeStyles: opts.styles ?? ['DAY'],
        maxSpreadPoints: opts.maxSpreadPoints ?? null,
      },
    });
    const account = await prisma.brokerAccount.create({
      data: {
        userId: user.id,
        platform: 'MT5',
        server: SERVER,
        login: String(Math.floor(Math.random() * 1e9)),
        providerAccountId: `ma-${randomUUID()}`,
        accessType: 'TRADING',
        isDemo: true,
        status: 'CONNECTED',
        autoTradeEnabled: true,
        ...opts.account,
      },
    });
    return { userId: user.id, accountId: account.id, providerAccountId: account.providerAccountId };
  };
  const setKill = (halted: boolean) =>
    prisma.appSetting.upsert({
      where: { key: KILL_SWITCH_KEY },
      create: { key: KILL_SWITCH_KEY, value: halted },
      update: { value: halted },
    });

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    savedKill = await prisma.appSetting.findUnique({
      where: { key: KILL_SWITCH_KEY },
      select: { value: true },
    });
    symbolName = `EX${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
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
          sortOrder: 987,
          maps: { create: { brokerServer: SERVER, brokerSymbol: `${symbolName}m` } },
        },
      })
    ).id;
    configId = (
      await prisma.engineConfig.create({
        data: { style: 'DAY', version: 960_000 + Math.floor(Math.random() * 9_999), params: {} },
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
          code: `EX_${randomUUID().slice(0, 8).toUpperCase()}`,
          name: 'Exec test',
          priceUsd: new Prisma.Decimal('49.00'),
          maxSymbols: 5,
          allowAutoTrading: true,
          allowedStyles: ['DAY'],
          sortOrder: 987,
        },
      })
    ).id;
  });

  beforeEach(async () => {
    gateway = new FakeGateway(`${symbolName}m`);
    trader = build();
    await setKill(false);
  });

  afterAll(async () => {
    await prisma.trade.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.dailyRiskState.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.riskSettings.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.brokerAccount.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.userSymbol.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.subscription.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.plan.deleteMany({ where: { id: planId } });
    await prisma.signal.deleteMany({ where: { symbolId } });
    await prisma.engineConfig.deleteMany({ where: { id: configId } });
    await prisma.symbol.deleteMany({ where: { id: symbolId } });
    if (savedKill === null) await prisma.appSetting.deleteMany({ where: { key: KILL_SWITCH_KEY } });
    else {
      await prisma.appSetting.update({
        where: { key: KILL_SWITCH_KEY },
        data: { value: savedKill.value ?? false },
      });
    }
    await prisma.$disconnect();
  });

  it('places one sized LIMIT order with SL and final TP, then alerts the customer', async () => {
    const c = await customer();
    const outcome = await trader.execute(c.accountId, signalId);
    expect(outcome.status).toBe('placed');
    expect(gateway.orders).toEqual([
      {
        account: c.providerAccountId,
        order: {
          clientId: expect.any(String),
          symbol: `${symbolName}m`,
          direction: 'BUY',
          orderType: 'LIMIT',
          volume: '0.06',
          openPrice: '1.0805',
          stopLoss: '1.079',
          takeProfit: '1.085',
        },
      },
    ]);
    const trade = await prisma.trade.findUniqueOrThrow({
      where: { idempotencyKey: AutoTrader.idempotencyKey(c.accountId, signalId) },
    });
    expect(trade).toMatchObject({ source: 'AUTO', status: 'PENDING', brokerOrderId: '5001' });
    expect(new Prisma.Decimal(trade.riskAmount ?? 0).toFixed(2)).toBe('9.00');
    const alert = await prisma.notification.findFirst({
      where: { userId: c.userId, type: 'TRADE_OPENED', channel: 'IN_APP' },
    });
    expect(alert?.title).toBe(`Auto trade: BUY 0.06 ${symbolName}`);

    await expect(trader.execute(c.accountId, signalId)).resolves.toEqual({
      status: 'skipped',
      reasons: ['DUPLICATE'],
    });
    expect(gateway.orders).toHaveLength(1);
  });

  it('never double-orders when the same job runs twice at once', async () => {
    const c = await customer();
    gateway.delayMs = 50;
    const [a, b] = await Promise.all([
      trader.execute(c.accountId, signalId),
      trader.execute(c.accountId, signalId),
    ]);
    expect([a.status, b.status].sort()).toEqual(['placed', 'skipped']);
    expect(gateway.orders).toHaveLength(1);
    expect(await prisma.trade.count({ where: { brokerAccountId: c.accountId } })).toBe(1);
  });

  it('an unclear broker answer is FAILED and a retried job sends nothing', async () => {
    const c = await customer();
    gateway.nextOrder = [new ExternalServiceError('MetaApi', 'timeout')];
    const first = await trader.execute(c.accountId, signalId);
    expect(first.status).toBe('unconfirmed');
    const trade = await prisma.trade.findFirstOrThrow({ where: { brokerAccountId: c.accountId } });
    expect(trade.status).toBe('FAILED');
    await expect(trader.execute(c.accountId, signalId)).resolves.toMatchObject({
      reasons: ['DUPLICATE'],
    });
    expect(gateway.orders).toHaveLength(1);
  });

  it('sends a MARKET order once price has reached the entry', async () => {
    const c = await customer();
    gateway.price = { bid: '1.07990', ask: '1.08000' };
    await trader.execute(c.accountId, signalId);
    expect(gateway.orders[0]?.order).toMatchObject({ orderType: 'MARKET', volume: '0.10' });
    expect(gateway.orders[0]?.order).not.toHaveProperty('openPrice');
  });

  it('skips when risk rules, plan or account say no', async () => {
    const styleOff = await customer({ styles: ['SWING'] });
    await expect(trader.execute(styleOff.accountId, signalId)).resolves.toEqual({
      status: 'skipped',
      reasons: ['STYLE_NOT_AUTO_TRADED'],
    });
    const wide = await customer({ maxSpreadPoints: 5 });
    await expect(trader.execute(wide.accountId, signalId)).resolves.toMatchObject({
      reasons: ['SPREAD_TOO_WIDE'],
    });
    const grace = await customer({ status: 'GRACE' });
    await expect(trader.execute(grace.accountId, signalId)).resolves.toMatchObject({
      reasons: ['NOT_ENTITLED'],
    });
    const off = await customer({ account: { autoTradeEnabled: false } });
    await expect(trader.execute(off.accountId, signalId)).resolves.toMatchObject({
      reasons: ['ACCOUNT_OFF'],
    });
    const live = await customer({ account: { isDemo: false } });
    await expect(trader.execute(live.accountId, signalId)).resolves.toMatchObject({
      reasons: ['LIVE_ACCOUNT'],
    });
    gateway.price = { bid: '1.07800', ask: '1.07810' };
    const late = await customer();
    await expect(trader.execute(late.accountId, signalId)).resolves.toMatchObject({
      reasons: ['PAST_STOP'],
    });
    gateway.price = { bid: '1.08190', ask: '1.08200' };

    await setKill(true);
    const halted = await customer();
    await expect(trader.execute(halted.accountId, signalId)).resolves.toMatchObject({
      reasons: ['KILL_SWITCH'],
    });
    expect(gateway.orders).toHaveLength(0);
  });

  it('queues one execution job per auto-trading account of the entitled users', async () => {
    const auto = await customer();
    const manual = await customer({ account: { autoTradeEnabled: false } });
    const queue = new RecordingJobQueue();
    const scheduler = new AutoTradeScheduler(new ExecutionRepository(prisma), queue);
    await expect(scheduler.schedule(signalId, [auto.userId, manual.userId])).resolves.toBe(1);
    expect(queue.jobs).toEqual([
      {
        queue: QUEUE_NAMES.EXECUTION,
        name: 'execute',
        data: { brokerAccountId: auto.accountId, signalId },
        jobId: `execute:${auto.accountId}:${signalId}`,
      },
    ]);
  });
});
