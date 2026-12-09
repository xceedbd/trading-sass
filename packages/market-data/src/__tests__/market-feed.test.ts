import type { BrokerCandle, CandleQuery, IBrokerGateway } from '@app/broker-gateway';
import { LoggerFactory } from '@app/core';
import { DatabaseClient, Prisma, type PrismaClient } from '@app/database';
import type { Timeframe } from '@app/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CandleCloser,
  CandleRepository,
  FeedSymbolRepository,
  MarketFeedService,
  TimeBuckets,
  type CandleClosedEvent,
  type ICandleClosedPublisher,
  type OhlcCandle,
} from '../index.js';
import { DAY, HOUR, m1Series, MINUTE, naiveAggregate } from './candle-fixtures.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const logger = LoggerFactory.silent();
const START = new Date('2026-03-01T00:00:00Z'); // Sunday
/** The database drops trailing zeros (1.09990 → 1.0999); compare values, not formatting. */
const canon = (list: readonly OhlcCandle[]) =>
  list.map((c) => {
    const n = (v: string) => v.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
    return { ...c, open: n(c.open), high: n(c.high), low: n(c.low), close: n(c.close) };
  });

/** Broker feed over an in-memory M1 history; H1/D1 are aggregated like the broker does. */
class FakeFeed implements IBrokerGateway {
  readonly provider = 'METAAPI' as const;
  m1: OhlcCandle[] = [];
  calls = 0;
  getSymbolSpec(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  placeOrder(): Promise<never> {
    return Promise.reject(new Error('feed never trades'));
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

  getCandles(
    _account: string,
    _symbol: string,
    tf: Timeframe,
    query: CandleQuery = {},
  ): Promise<BrokerCandle[]> {
    this.calls++;
    const source =
      tf === 'M1'
        ? this.m1
        : tf === 'H1'
          ? naiveAggregate(this.m1, HOUR)
          : tf === 'D1'
            ? naiveAggregate(this.m1, DAY)
            : [];
    const upTo = query.before?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const window = source.filter((c) => c.time.getTime() <= upTo).slice(-(query.limit ?? 1000));
    return Promise.resolve(
      window.map((c) => ({
        symbol: 'TESTm',
        timeframe: tf,
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        tickVolume: c.volume,
        spread: null,
      })),
    );
  }
  provisionAccount(): never {
    throw new Error('not used');
  }
  deployAccount(): never {
    throw new Error('not used');
  }
  undeployAccount(): never {
    throw new Error('not used');
  }
  removeAccount(): never {
    throw new Error('not used');
  }
  getAccountStatus(): never {
    throw new Error('not used');
  }
  getAccountInfo(): never {
    throw new Error('not used');
  }
  getPrice(): never {
    throw new Error('not used');
  }
}

class RecordingPublisher implements ICandleClosedPublisher {
  events: CandleClosedEvent[] = [];
  publish(events: readonly CandleClosedEvent[]): Promise<void> {
    this.events.push(...events);
    return Promise.resolve();
  }
}

describe.runIf(Boolean(dbUrl))('market data with MySQL', () => {
  let prisma: PrismaClient;
  let candles: CandleRepository;
  let symbolId: string;
  const feed = new FakeFeed();
  const publisher = new RecordingPublisher();
  let service: MarketFeedService;
  const history = m1Series(START, 3 * 24 * 60 + 60, new Set([700, 701])); // 3 days + 1h, two missing minutes

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    candles = new CandleRepository(prisma);
    const symbol = await prisma.symbol.create({
      data: {
        name: `T${randomUUID().slice(0, 8).toUpperCase()}`,
        assetClass: 'FX',
        digits: 5,
        pipSize: new Prisma.Decimal('0.0001'),
        contractSize: new Prisma.Decimal('100000'),
        feedSymbol: 'TESTm',
        sortOrder: 9_999,
      },
    });
    symbolId = symbol.id;
    // Only this symbol is active for the feed service in these tests.
    const symbols = new FeedSymbolRepository(prisma);
    const scoped = Object.assign(Object.create(symbols) as FeedSymbolRepository, {
      active: async () => (await symbols.active()).filter((s) => s.id === symbolId),
    });
    const buckets = new TimeBuckets();
    service = new MarketFeedService(
      logger,
      feed,
      scoped,
      candles,
      new CandleCloser(candles, buckets),
      publisher,
      {
        feedAccountId: 'feed-account',
        backfillDays: { M1: 2, H1: 3, D1: 3 },
      },
      buckets,
    );
  });

  afterAll(async () => {
    await prisma.symbol.delete({ where: { id: symbolId } }); // candles cascade
    await prisma.$disconnect();
  });

  it('asks for a backfill before polling a symbol with no candles', async () => {
    feed.m1 = history.filter((c) => c.time < new Date(START.getTime() + 3 * DAY));
    const result = await service.poll(new Date(START.getTime() + 3 * DAY));
    expect(result.needsBackfill).toEqual([symbolId]);
  });

  it('backfills broker M1/H1/D1 and resamples the other timeframes', async () => {
    const now = new Date(START.getTime() + 3 * DAY); // 2026-03-04 00:00
    const result = await service.backfill(symbolId, now);
    expect(result.inserted.M1).toBe(2 * 24 * 60 - 1); // two days back; the candle exactly at the start bound is excluded
    expect(result.inserted.H1).toBe(3 * 24 - 1);
    expect(result.inserted.D1).toBe(2);
    // H4 comes from broker H1 (3 days back, first partial bucket skipped).
    const h4From = new Date(now.getTime() - 3 * DAY + 4 * HOUR);
    const h4 = await candles.range(symbolId, 'H4', h4From, now);
    expect(h4).toHaveLength(3 * 6 - 1);
    expect(canon(h4)).toEqual(
      canon(naiveAggregate(feed.m1, 4 * HOUR).filter((c) => c.time >= h4From && c.time < now)),
    );
    // M15 comes from broker M1 (2 days back).
    const m15From = new Date(now.getTime() - 2 * DAY + 15 * MINUTE);
    const m15 = await candles.range(symbolId, 'M15', m15From, now);
    expect(m15).toHaveLength(2 * 96 - 1);
    expect(canon(m15)).toEqual(
      canon(naiveAggregate(feed.m1, 15 * MINUTE).filter((c) => c.time >= m15From && c.time < now)),
    );
  });

  it('backfill is safe to run twice', async () => {
    const before = await prisma.candle.count({ where: { symbolId } });
    await service.backfill(symbolId, new Date(START.getTime() + 3 * DAY));
    expect(await prisma.candle.count({ where: { symbolId } })).toBe(before);
  });

  it('polls new closed M1 candles, closes higher timeframes and publishes each close once', async () => {
    publisher.events = [];
    feed.m1 = history; // 1 more hour arrived
    const now = new Date(START.getTime() + 3 * DAY + HOUR + 20_000); // 01:00:20 next day, 00:59 M1 closed
    const result = await service.poll(now);
    expect(result).toMatchObject({ newM1: 60, failed: 0, needsBackfill: [] });
    const count = (tf: Timeframe) => publisher.events.filter((e) => e.timeframe === tf).length;
    expect(count('M1')).toBe(60);
    expect(count('M5')).toBe(12);
    expect(count('H1')).toBe(1);
    expect(count('H4')).toBe(0); // 00:00–04:00 still open
    const keys = publisher.events.map((e) => `${e.timeframe}@${e.time.toISOString()}`);
    expect(new Set(keys).size).toBe(keys.length);
    const h1 = await candles.latest(symbolId, 'H1', 1);
    expect(canon(h1)).toEqual(canon(naiveAggregate(history, HOUR).slice(-1)));
  });

  it('a second poll with nothing new publishes nothing', async () => {
    publisher.events = [];
    const result = await service.poll(new Date(START.getTime() + 3 * DAY + HOUR + 40_000));
    expect(result.newM1).toBe(0);
    expect(publisher.events).toEqual([]);
  });

  it('closes a bucket whose last minute had no candle when the next one arrives', async () => {
    publisher.events = [];
    const closer = new CandleCloser(candles);
    const base = new Date(START.getTime() + 4 * DAY); // fresh day, nothing stored
    const rows = m1Series(base, 7).filter((_, i) => i !== 4); // minute 4 missing
    await candles.insertMany(symbolId, 'M1', rows);
    const events = await closer.close(
      symbolId,
      rows.map((c) => c.time),
      null,
    );
    const m5 = events.filter((e) => e.timeframe === 'M5');
    expect(m5.map((e) => e.time)).toEqual([base]); // 00:00–00:05 closed by the 00:05 candle
    const again = await closer.close(
      symbolId,
      [rows.at(-1)?.time ?? base],
      rows.at(-2)?.time ?? null,
    );
    expect(again.filter((e) => e.timeframe === 'M5')).toEqual([]);
  });
});
