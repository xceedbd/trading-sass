import { FixedClock, LoggerFactory, QUEUE_NAMES, type QueueProducer } from '@app/core';
import type { BackfillResult, PollResult } from '@app/market-data';
import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../config/worker-env.js';
import { createWorkers } from '../jobs/index.js';
import {
  CANDLE_CLOSED_JOB,
  MarketDataWiring,
  QueueBackfillScheduler,
  QueueCandleClosedPublisher,
} from '../jobs/market-data/market-data-wiring.js';
import {
  MARKET_BACKFILL_JOB,
  MARKET_POLL_JOB,
  MarketDataWorker,
  type IBackfillScheduler,
  type IMarketFeed,
} from '../jobs/market-data/market-data.worker.js';

const logger = LoggerFactory.silent();
const clock = new FixedClock('2026-12-09T12:00:30.000Z');
const job = (name: string, data: unknown) => ({ id: '1', name, data, attemptsMade: 0 });

class FakeFeed implements IMarketFeed {
  polls: Date[] = [];
  backfills: string[] = [];
  poll(now: Date): Promise<PollResult> {
    this.polls.push(now);
    return Promise.resolve({
      symbols: 2,
      newM1: 1,
      closed: 3,
      failed: 0,
      needsBackfill: ['sym-new'],
    });
  }
  backfill(symbolId: string): Promise<BackfillResult> {
    this.backfills.push(symbolId);
    return Promise.resolve({ symbolId, inserted: { M1: 10 } });
  }
}

class FakeScheduler implements IBackfillScheduler {
  requested: string[] = [];
  requestBackfill(symbolId: string): Promise<void> {
    this.requested.push(symbolId);
    return Promise.resolve();
  }
}

class FakeProducer {
  jobs: { name: string; data: unknown; jobId: string | undefined }[] = [];
  enqueue(name: string, data: unknown, options: { jobId?: string } = {}): Promise<void> {
    this.jobs.push({ name, data, jobId: options.jobId });
    return Promise.resolve();
  }
}

describe('MarketDataWorker', () => {
  it('polls at the clock time and requests backfills for symbols without candles', async () => {
    const feed = new FakeFeed();
    const scheduler = new FakeScheduler();
    const worker = new MarketDataWorker(logger, clock, feed, scheduler);
    expect(worker.queueName).toBe(QUEUE_NAMES.MARKET_DATA);
    await expect(worker.handle(job(MARKET_POLL_JOB, {}))).resolves.toMatchObject({
      newM1: 1,
      closed: 3,
    });
    expect(feed.polls[0]?.toISOString()).toBe('2026-12-09T12:00:30.000Z');
    expect(scheduler.requested).toEqual(['sym-new']);
  });

  it('runs a backfill job for one symbol', async () => {
    const feed = new FakeFeed();
    const worker = new MarketDataWorker(logger, clock, feed, new FakeScheduler());
    await expect(worker.handle(job(MARKET_BACKFILL_JOB, { symbolId: 'sym-1' }))).resolves.toEqual({
      symbolId: 'sym-1',
      inserted: { M1: 10 },
    });
    await expect(worker.handle(job(MARKET_BACKFILL_JOB, {}))).rejects.toThrow(/symbolId/);
  });

  it('is only created when market data is wired', () => {
    const base = { logger, clock, redis: null as unknown as Redis };
    expect(createWorkers(base).map((w) => w.queueName)).not.toContain(QUEUE_NAMES.MARKET_DATA);
    const wired = createWorkers({
      ...base,
      marketData: { feed: new FakeFeed(), scheduler: new FakeScheduler() },
    });
    expect(wired.map((w) => w.queueName)).toContain(QUEUE_NAMES.MARKET_DATA);
  });
});

describe('market data queue wiring', () => {
  it('publishes one candle.closed job per candle with a deterministic id', async () => {
    const producer = new FakeProducer();
    const publisher = new QueueCandleClosedPublisher(producer as unknown as QueueProducer);
    const time = new Date('2026-12-09T12:00:00.000Z');
    await publisher.publish([
      { symbolId: 's1', timeframe: 'M1', time },
      { symbolId: 's1', timeframe: 'M5', time },
    ]);
    expect(producer.jobs).toEqual([
      {
        name: CANDLE_CLOSED_JOB,
        data: { symbolId: 's1', timeframe: 'M1', time: time.toISOString() },
        jobId: `candle:s1:M1:${String(time.getTime())}`,
      },
      {
        name: CANDLE_CLOSED_JOB,
        data: { symbolId: 's1', timeframe: 'M5', time: time.toISOString() },
        jobId: `candle:s1:M5:${String(time.getTime())}`,
      },
    ]);
  });

  it('queues a backfill once per symbol', async () => {
    const producer = new FakeProducer();
    await new QueueBackfillScheduler(producer as unknown as QueueProducer).requestBackfill('s9');
    expect(producer.jobs).toEqual([
      { name: MARKET_BACKFILL_JOB, data: { symbolId: 's9' }, jobId: 'backfill:s9' },
    ]);
  });

  it('needs both the MetaApi token and the feed account id; offset must be whole hours', () => {
    const env = { REDIS_URL: 'redis://localhost:6379' };
    expect(MarketDataWiring.isConfigured(loadWorkerConfig(env))).toBe(false);
    expect(MarketDataWiring.isConfigured(loadWorkerConfig({ ...env, METAAPI_TOKEN: 't' }))).toBe(
      false,
    );
    const full = loadWorkerConfig({
      ...env,
      METAAPI_TOKEN: 't',
      METAAPI_FEED_ACCOUNT_ID: 'a',
      FEED_SERVER_OFFSET_MINUTES: '120',
    });
    expect(MarketDataWiring.isConfigured(full)).toBe(true);
    expect(full.get('MARKET_POLL_INTERVAL_MS')).toBe(5_000);
    expect(full.get('BACKFILL_M1_DAYS')).toBe(7);
    expect(() => loadWorkerConfig({ ...env, FEED_SERVER_OFFSET_MINUTES: '90' })).toThrow();
  });
});
