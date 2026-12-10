import {
  FixedClock,
  LoggerFactory,
  MarketHours,
  MonitorStore,
  StaticQueueMonitor,
  type KeyValueClient,
  type QueueCounts,
} from '@app/core';
import type { NotificationEvent, Notifier } from '@app/notifications';
import { describe, expect, it } from 'vitest';
import type { MonitoringRepository } from '../jobs/monitoring/monitoring.repository.js';
import { SystemChecks } from '../jobs/monitoring/system-checks.js';
import { SystemMonitor } from '../jobs/monitoring/system-monitor.js';

// Wednesday, market open.
const NOW = new Date('2026-12-09T12:00:00Z');
const MIN = 60_000;

const checks = new SystemChecks({
  queueLagMs: 2 * MIN,
  feedStaleMs: 5 * MIN,
  failedOrders: 3,
  failedOrdersWindowMs: 15 * MIN,
  heartbeatStaleMs: 3 * MIN,
});

class MemoryKv implements KeyValueClient {
  readonly values = new Map<string, string>();
  get(key: string): Promise<string | null> {
    return Promise.resolve(this.values.get(key) ?? null);
  }
  set(key: string, value: string): Promise<unknown> {
    this.values.set(key, value);
    return Promise.resolve('OK');
  }
}

const queue = (over: Partial<QueueCounts> = {}): QueueCounts => ({
  queue: 'execution',
  waiting: 0,
  active: 0,
  delayed: 0,
  failed: 0,
  oldestWaitingMs: null,
  ...over,
});

describe('MarketHours', () => {
  it('is closed from Friday 20:00 to Sunday 22:00 UTC', () => {
    expect(MarketHours.isOpen(new Date('2026-12-11T19:59:00Z'))).toBe(true);
    expect(MarketHours.isOpen(new Date('2026-12-11T20:00:00Z'))).toBe(false);
    expect(MarketHours.isOpen(new Date('2026-12-12T12:00:00Z'))).toBe(false);
    expect(MarketHours.isOpen(new Date('2026-12-13T21:59:00Z'))).toBe(false);
    expect(MarketHours.isOpen(new Date('2026-12-13T22:00:00Z'))).toBe(true);
  });
});

describe('SystemChecks', () => {
  it('heartbeat fails when missing or stale', () => {
    expect(checks.heartbeat(null, NOW).status).toBe('fail');
    expect(checks.heartbeat(new Date(NOW.getTime() - 4 * MIN), NOW).status).toBe('fail');
    expect(checks.heartbeat(new Date(NOW.getTime() - MIN), NOW).status).toBe('ok');
  });

  it('queue lag fails only when the oldest waiting job is too old', () => {
    const [idle, busy, stuck] = checks.queues([
      queue(),
      queue({ queue: 'analysis', waiting: 4, oldestWaitingMs: MIN }),
      queue({ waiting: 7, oldestWaitingMs: 3 * MIN }),
    ]);
    expect(idle?.status).toBe('ok');
    expect(busy?.status).toBe('ok');
    expect(stuck).toMatchObject({ name: 'queue-lag:execution', status: 'fail', value: 3 * MIN });
    expect(stuck?.message).toContain('7 jobs waiting');
  });

  it('feed fails on a stale or missing symbol while open, skips when closed', () => {
    const fresh = new Date(NOW.getTime() - 2 * MIN);
    expect(checks.feed([{ symbol: 'XAUUSD', time: fresh }], NOW).status).toBe('ok');
    const stale = checks.feed(
      [
        { symbol: 'XAUUSD', time: fresh },
        { symbol: 'EURUSD', time: new Date(NOW.getTime() - 10 * MIN) },
        { symbol: 'GBPUSD', time: null },
      ],
      NOW,
    );
    expect(stale.status).toBe('fail');
    expect(stale.message).toBe('No new candles for EURUSD, GBPUSD');
    expect(
      checks.feed([{ symbol: 'XAUUSD', time: null }], new Date('2026-12-12T12:00:00Z')),
    ).toMatchObject({ status: 'skipped', message: 'Market closed' });
    expect(checks.feed(null, NOW).status).toBe('skipped');
  });

  it('failed orders fail at the threshold', () => {
    expect(checks.failedOrders(2).status).toBe('ok');
    expect(checks.failedOrders(3).status).toBe('fail');
    expect(checks.failedOrders(null).status).toBe('skipped');
  });
});

describe('SystemMonitor', () => {
  const setup = (failed: { count: number }) => {
    const clock = new FixedClock(NOW.toISOString());
    // The heartbeat and the feed keep up with the clock.
    const kv = new MemoryKv();
    const realGet = kv.get.bind(kv);
    kv.get = (key: string) =>
      key === 'worker:heartbeat' ? Promise.resolve(clock.now().toISOString()) : realGet(key);
    const sent: NotificationEvent[] = [];
    const notifier = {
      notify: (e: NotificationEvent) => {
        sent.push(e);
        return Promise.resolve({ created: true, queued: [], muted: null });
      },
    } as unknown as Notifier;
    const repo = {
      latestM1: () =>
        Promise.resolve([{ symbol: 'XAUUSD', time: new Date(clock.now().getTime() - MIN) }]),
      failedOrders: () => Promise.resolve(failed.count),
      adminIds: () => Promise.resolve(['admin-1', 'admin-2']),
    } as unknown as MonitoringRepository;
    const monitor = new SystemMonitor({
      logger: LoggerFactory.silent(),
      clock,
      store: new MonitorStore(kv),
      queues: new StaticQueueMonitor({ counts: [queue()] }),
      checks,
      repo,
      notifier,
      feedConfigured: true,
      failedOrdersWindowMs: 15 * MIN,
      alertCooldownMs: 30 * MIN,
      reportTtlSeconds: 300,
      webBaseUrl: 'https://app.example.com',
    });
    return { kv, sent, monitor, clock };
  };

  it('stores the report and stays quiet when all is well', async () => {
    const { kv, sent, monitor } = setup({ count: 0 });
    const report = await monitor.run();
    expect(report.checks.map((c) => c.status)).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(await new MonitorStore(kv).report()).toEqual(report);
    expect(sent).toHaveLength(0);
  });

  it('alerts every admin once per cooldown, then on recovery', async () => {
    const failed = { count: 5 };
    const { sent, monitor, clock } = setup(failed);
    await monitor.run();
    expect(sent.map((s) => [s.userId, s.type, s.title])).toEqual([
      ['admin-1', 'SYSTEM_ALERT', 'System alert: failed-orders'],
      ['admin-2', 'SYSTEM_ALERT', 'System alert: failed-orders'],
    ]);
    expect(sent[0]?.url).toBe('https://app.example.com/admin');

    clock.advance(10 * MIN);
    await monitor.run();
    expect(sent).toHaveLength(2);

    clock.advance(25 * MIN);
    await monitor.run();
    expect(sent).toHaveLength(4);

    failed.count = 0;
    clock.advance(MIN);
    await monitor.run();
    expect(sent.slice(4).map((s) => s.title)).toEqual([
      'Recovered: failed-orders',
      'Recovered: failed-orders',
    ]);
    clock.advance(MIN);
    await monitor.run();
    expect(sent).toHaveLength(6);
  });

  it('a check that throws is reported as failing, the rest still run', async () => {
    const { monitor } = setup({ count: 0 });
    const broken = monitor as unknown as { d: { repo: { failedOrders: () => Promise<number> } } };
    broken.d.repo.failedOrders = () => Promise.reject(new Error('db down'));
    const report = await monitor.run();
    expect(report.checks.find((c) => c.name === 'failed-orders')).toMatchObject({
      status: 'fail',
      message: 'The check could not run',
    });
    expect(report.checks.find((c) => c.name === 'feed')?.status).toBe('ok');
  });
});
