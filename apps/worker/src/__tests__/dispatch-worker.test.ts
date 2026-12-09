import {
  FixedClock,
  LIVE_EVENTS_CHANNEL,
  LoggerFactory,
  QUEUE_NAMES,
  RecordingJobQueue,
  type LiveMessage,
} from '@app/core';
import { EntitlementService, UserSymbolRepository } from '@app/billing';
import { DatabaseClient, Prisma, type PrismaClient } from '@app/database';
import { NotificationRepository, Notifier } from '@app/notifications';
import type { SignalAlertDto } from '@app/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorkers } from '../jobs/index.js';
import { DispatchRepository, type SignalToDispatch } from '../jobs/dispatch/dispatch.repository.js';
import {
  DispatchScheduler,
  SignalDispatchWorker,
  SignalListeners,
} from '../jobs/dispatch/dispatch.worker.js';
import { RedisLivePublisher } from '../jobs/dispatch/redis-live-publisher.js';
import { SignalAlert } from '../jobs/dispatch/signal-alert.js';
import { SignalDispatcher } from '../jobs/dispatch/signal-dispatcher.js';

const logger = LoggerFactory.silent();
const ID = 'cm0abcdefghijklmnopqrstu';
const clock = new FixedClock('2026-12-09T12:00:00Z');

class RecordingLive {
  readonly messages: LiveMessage[] = [];
  publish(message: LiveMessage): Promise<void> {
    this.messages.push(message);
    return Promise.resolve();
  }
}

const signalRow = (over: Partial<SignalToDispatch> = {}): SignalToDispatch =>
  ({
    id: ID,
    symbolId: 'sym1',
    style: 'DAY',
    direction: 'SELL',
    status: 'PENDING',
    entryLow: new Prisma.Decimal('2650.1'),
    entryHigh: new Prisma.Decimal('2651.25'),
    entry: new Prisma.Decimal('2650.5'),
    stopLoss: new Prisma.Decimal('2655'),
    takeProfit1: new Prisma.Decimal('2641.5'),
    takeProfitFinal: new Prisma.Decimal('2636.4'),
    riskReward: new Prisma.Decimal('3.1'),
    confluenceCount: 4,
    expiresAt: new Date('2026-12-09T18:00:00Z'),
    createdAt: new Date('2026-12-09T11:59:00Z'),
    symbol: { name: 'XAUUSD', digits: 3 },
    ...over,
  }) as SignalToDispatch;

describe('SignalAlert', () => {
  it('formats prices with the symbol digits and writes a short alert', () => {
    const dto = SignalAlert.dto(signalRow());
    expect(dto).toMatchObject({
      symbol: 'XAUUSD',
      entry: '2650.500',
      entryLow: '2650.100',
      stopLoss: '2655.000',
      riskReward: '3.10',
      createdAt: '2026-12-09T11:59:00.000Z',
    });
    expect(SignalAlert.title(dto)).toBe('XAUUSD SELL · Day trading');
    expect(SignalAlert.body(dto)).toBe(
      [
        'Entry 2650.500 (zone 2650.100 – 2651.250)',
        'SL 2655.000',
        'TP1 2641.500 · TP 2636.400',
        'RR 1:3.10 · 4 confluences',
      ].join('\n'),
    );
  });
});

describe('SignalDispatcher', () => {
  const build = (row: SignalToDispatch | null, users: string[]) => {
    const notified: { userId: string; signalId?: string; url?: string }[] = [];
    const live = new RecordingLive();
    const dispatcher = new SignalDispatcher(
      logger,
      clock,
      { findToDispatch: () => Promise.resolve(row) },
      { entitledUsers: () => Promise.resolve(users) },
      {
        notify: (event) => {
          notified.push(event);
          return Promise.resolve({ created: true, queued: [], muted: null });
        },
      },
      live,
      'https://app.example/',
    );
    return { dispatcher, notified, live };
  };

  it('queues auto trades for the entitled users before alerting them', async () => {
    const order: string[] = [];
    const scheduled: { signalId: string; users: readonly string[] }[] = [];
    const dispatcher = new SignalDispatcher(
      logger,
      clock,
      { findToDispatch: () => Promise.resolve(signalRow()) },
      { entitledUsers: () => Promise.resolve(['u1', 'u2']) },
      {
        notify: () => {
          order.push('notify');
          return Promise.resolve({ created: true, queued: [], muted: null });
        },
      },
      new RecordingLive(),
      'https://app.example',
      {
        schedule: (signalId, users) => {
          order.push('schedule');
          scheduled.push({ signalId, users });
          return Promise.resolve(3);
        },
      },
    );
    await expect(dispatcher.dispatch(ID)).resolves.toMatchObject({ executions: 3 });
    expect(scheduled).toEqual([{ signalId: ID, users: ['u1', 'u2'] }]);
    expect(order[0]).toBe('schedule');
  });

  it('alerts each entitled user and sends one live event to them', async () => {
    const { dispatcher, notified, live } = build(signalRow(), ['u1', 'u2']);
    await expect(dispatcher.dispatch(ID)).resolves.toEqual({
      status: 'dispatched',
      users: 2,
      alerted: 2,
      executions: 0,
    });
    expect(notified.map((n) => [n.userId, n.signalId, n.url])).toEqual([
      ['u1', ID, `https://app.example/signals/${ID}`],
      ['u2', ID, `https://app.example/signals/${ID}`],
    ]);
    expect(live.messages).toHaveLength(1);
    expect(live.messages[0]?.event).toBe('signal.created');
    expect(live.messages[0]?.userIds).toEqual(['u1', 'u2']);
    expect((live.messages[0]?.payload as SignalAlertDto).entry).toBe('2650.500');
  });

  it('skips missing, closed and expired signals and sends nothing live without users', async () => {
    await expect(build(null, ['u1']).dispatcher.dispatch(ID)).resolves.toEqual({
      status: 'skipped',
      reason: 'not_found',
    });
    await expect(
      build(signalRow({ status: 'SL_HIT' }), ['u1']).dispatcher.dispatch(ID),
    ).resolves.toMatchObject({ reason: 'closed' });
    await expect(
      build(signalRow({ expiresAt: new Date('2026-12-09T12:00:00Z') }), ['u1']).dispatcher.dispatch(
        ID,
      ),
    ).resolves.toMatchObject({ reason: 'expired' });
    const nobody = build(signalRow(), []);
    await expect(nobody.dispatcher.dispatch(ID)).resolves.toMatchObject({ users: 0 });
    expect(nobody.live.messages).toEqual([]);
  });
});

describe('dispatch queue', () => {
  it('validates jobs, queues one dispatch per signal and tells every listener', async () => {
    const seen: string[] = [];
    const worker = new SignalDispatchWorker(logger, {
      dispatch: (id) => {
        seen.push(id);
        return Promise.resolve({ status: 'dispatched', users: 0, alerted: 0, executions: 0 });
      },
    });
    expect(worker.queueName).toBe(QUEUE_NAMES.SIGNAL_DISPATCH);
    await worker.handle({ name: 'dispatch', data: { signalId: ID }, attemptsMade: 0 });
    await expect(
      worker.handle({ name: 'dispatch', data: { signalId: 'x' }, attemptsMade: 0 }),
    ).rejects.toThrow();
    expect(seen).toEqual([ID]);

    const jobs = new RecordingJobQueue();
    const other: string[] = [];
    await new SignalListeners([
      new DispatchScheduler(logger, jobs),
      {
        signalCreated: (id) => {
          other.push(id);
          return Promise.resolve();
        },
      },
    ]).signalCreated(ID);
    expect(jobs.jobs.map((j) => [j.queue, j.name, j.jobId])).toEqual([
      [QUEUE_NAMES.SIGNAL_DISPATCH, 'dispatch', `dispatch:${ID}`],
    ]);
    expect(other).toEqual([ID]);
  });

  it('is registered only with a database and publishes on the live channel', async () => {
    const base = { logger, clock, redis: {} as never };
    const dispatch = {
      dispatch: () => Promise.resolve({ status: 'skipped' as const, reason: 'not_found' as const }),
    };
    expect(createWorkers(base).map((w) => w.queueName)).not.toContain(QUEUE_NAMES.SIGNAL_DISPATCH);
    expect(createWorkers({ ...base, dispatch }).map((w) => w.queueName)).toContain(
      QUEUE_NAMES.SIGNAL_DISPATCH,
    );
    const published: [string, string][] = [];
    await new RedisLivePublisher({
      publish: (channel: string, message: string) => {
        published.push([channel, message]);
        return Promise.resolve(1);
      },
    }).publish({ event: 'signal.created', userIds: ['u1'], payload: { id: ID } });
    expect(published).toEqual([
      [
        LIVE_EVENTS_CHANNEL,
        JSON.stringify({ event: 'signal.created', userIds: ['u1'], payload: { id: ID } }),
      ],
    ]);
  });
});

const dbUrl = process.env['TEST_DATABASE_URL'];

describe.runIf(Boolean(dbUrl))('SignalDispatcher with MySQL', () => {
  let prisma: PrismaClient;
  const userIds: string[] = [];
  const planIds: string[] = [];
  let symbolId = '';
  let otherSymbolId = '';
  let configId = '';

  const symbol = async () => {
    const name = `DS${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    const s = await prisma.symbol.create({
      data: {
        name,
        assetClass: 'FX',
        digits: 5,
        pipSize: '0.0001',
        contractSize: '100000',
        feedSymbol: `${name}m`,
        sortOrder: 970,
      },
    });
    return s.id;
  };
  const plan = async (allowedStyles: string[]) => {
    const p = await prisma.plan.create({
      data: {
        code: `DS_${randomUUID().slice(0, 8).toUpperCase()}`,
        name: 'Dispatch test',
        priceUsd: new Prisma.Decimal('49.00'),
        maxSymbols: 5,
        allowedStyles,
        sortOrder: 970,
      },
    });
    planIds.push(p.id);
    return p.id;
  };
  const user = async (planId: string | null, status: 'ACTIVE' | 'EXPIRED' = 'ACTIVE') => {
    const u = await prisma.user.create({
      data: {
        email: `dispatch-${randomUUID()}@example.com`,
        passwordHash: 'x',
        status: 'ACTIVE',
      },
    });
    userIds.push(u.id);
    if (planId) await prisma.subscription.create({ data: { userId: u.id, planId, status } });
    return u.id;
  };

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    symbolId = await symbol();
    otherSymbolId = await symbol();
    const config = await prisma.engineConfig.create({
      data: { style: 'DAY', version: 980_000 + Math.floor(Math.random() * 9_999), params: {} },
    });
    configId = config.id;
  });
  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.userSymbol.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.subscription.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.plan.deleteMany({ where: { id: { in: planIds } } });
    await prisma.signal.deleteMany({ where: { symbolId: { in: [symbolId, otherSymbolId] } } });
    await prisma.engineConfig.deleteMany({ where: { id: configId } });
    await prisma.symbol.deleteMany({ where: { id: { in: [symbolId, otherSymbolId] } } });
    await prisma.$disconnect();
  });

  it('only entitled users receive the signal, once', async () => {
    const entitlements = new EntitlementService(new UserSymbolRepository(prisma));
    const dayPlan = await plan(['DAY', 'SWING']);
    const swingOnly = await plan(['SWING']);
    const follower = await user(dayPlan);
    const otherPair = await user(dayPlan);
    const wrongStyle = await user(swingOnly);
    const lapsed = await user(dayPlan);
    await entitlements.replaceSelection(follower, [{ symbolId, styles: ['DAY'] }]);
    await entitlements.replaceSelection(otherPair, [{ symbolId: otherSymbolId, styles: ['DAY'] }]);
    await entitlements.replaceSelection(wrongStyle, [{ symbolId, styles: ['SWING'] }]);
    await entitlements.replaceSelection(lapsed, [{ symbolId, styles: ['DAY'] }]);
    await prisma.subscription.updateMany({
      where: { userId: lapsed },
      data: { status: 'EXPIRED' },
    });

    const signal = await prisma.signal.create({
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
        timeframes: {},
        analysisSnapshot: {},
        dedupeKey: `${symbolId}|dispatch-test`,
        expiresAt: new Date('2026-12-10T00:00:00Z'),
      },
    });
    const jobs = new RecordingJobQueue();
    const live = new RecordingLive();
    const dispatcher = new SignalDispatcher(
      logger,
      clock,
      new DispatchRepository(prisma),
      entitlements,
      new Notifier(logger, clock, new NotificationRepository(prisma), jobs),
      live,
      'https://app.example',
    );

    await expect(dispatcher.dispatch(signal.id)).resolves.toEqual({
      status: 'dispatched',
      users: 1,
      alerted: 1,
      executions: 0,
    });
    expect(live.messages.map((m) => m.userIds)).toEqual([[follower]]);
    const rows = await prisma.notification.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, channel: true, signalId: true, title: true },
    });
    expect(rows).toEqual([
      {
        userId: follower,
        channel: 'IN_APP',
        signalId: signal.id,
        title: expect.stringContaining('BUY'),
      },
    ]);
    // A retried job stores no second alert.
    await expect(dispatcher.dispatch(signal.id)).resolves.toMatchObject({ users: 1, alerted: 0 });
    expect(await prisma.notification.count({ where: { userId: follower } })).toBe(1);
  });
});
