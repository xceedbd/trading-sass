import type { IBrokerGateway } from '@app/broker-gateway';
import type { Logger } from '@app/core';
import type { Timeframe } from '@app/shared';
import type { CandleCloser } from './candle-closer.js';
import { CandleResampler } from './candle-resampler.js';
import type { CandleRepository } from './candle.repository.js';
import type { FeedSymbol, FeedSymbolRepository } from './feed-symbol.repository.js';
import { DERIVED_TIMEFRAMES, SOURCE_TIMEFRAME, TimeBuckets } from './time-buckets.js';
import type { ICandleClosedPublisher, OhlcCandle } from './types.js';

const DAY = 86_400_000;
const PAGE = 1_000;
/** Safety stop for paging back through history. */
const MAX_PAGES = 200;

export interface MarketFeedOptions {
  /** MetaApi account id of the owner's feed account (Exness). */
  feedAccountId: string;
  backfillDays: { M1: number; H1: number; D1: number };
}

export interface PollResult {
  symbols: number;
  newM1: number;
  closed: number;
  failed: number;
  needsBackfill: string[];
}

export interface BackfillResult {
  symbolId: string;
  inserted: Partial<Record<Timeframe, number>>;
}

/**
 * Market data from the feed account (ARCHITECTURE §6 A):
 * - `backfill`: broker M1/H1/D1 history, then every other timeframe resampled
 *   (M2–M30 from M1, H4–H12 from H1, W1/MN1 from D1). Broker H1/D1 are kept.
 * - `poll`: new closed M1 candles since the last stored one, then
 *   `CandleCloser` closes higher timeframes and events are published.
 * Only closed candles are stored. One symbol failing does not stop the rest.
 */
export class MarketFeedService {
  private readonly resampler: CandleResampler;

  constructor(
    private readonly logger: Logger,
    private readonly gateway: IBrokerGateway,
    private readonly symbols: FeedSymbolRepository,
    private readonly candles: CandleRepository,
    private readonly closer: CandleCloser,
    private readonly publisher: ICandleClosedPublisher,
    private readonly options: MarketFeedOptions,
    private readonly buckets: TimeBuckets = new TimeBuckets(),
  ) {
    this.resampler = new CandleResampler(buckets);
  }

  async poll(now: Date): Promise<PollResult> {
    const result: PollResult = { symbols: 0, newM1: 0, closed: 0, failed: 0, needsBackfill: [] };
    for (const symbol of await this.symbols.active()) {
      result.symbols++;
      try {
        const last = await this.candles.latestTime(symbol.id, 'M1');
        if (!last) {
          result.needsBackfill.push(symbol.id);
          continue;
        }
        const fresh = await this.fetchSince(symbol, 'M1', last, now);
        if (fresh.length === 0) continue;
        await this.candles.insertMany(symbol.id, 'M1', fresh);
        const events = await this.closer.close(
          symbol.id,
          fresh.map((c) => c.time),
          last,
        );
        await this.publisher.publish(events);
        result.newM1 += fresh.length;
        result.closed += events.length;
      } catch (err) {
        result.failed++;
        this.logger.error({ err, symbol: symbol.name }, 'market data poll failed');
      }
    }
    return result;
  }

  async backfill(symbolId: string, now: Date): Promise<BackfillResult> {
    const symbol = await this.symbols.byId(symbolId);
    if (!symbol) throw new Error(`Unknown symbol ${symbolId}`);
    const inserted: BackfillResult['inserted'] = {};
    const ranges: Partial<Record<Timeframe, Date>> = {};
    for (const tf of ['D1', 'H1', 'M1'] as const) {
      const since = new Date(now.getTime() - this.options.backfillDays[tf] * DAY);
      ranges[tf] = since;
      const history = await this.fetchSince(symbol, tf, since, now);
      inserted[tf] = await this.candles.insertMany(symbol.id, tf, history);
    }
    for (const tf of DERIVED_TIMEFRAMES) {
      const source = SOURCE_TIMEFRAME[tf] ?? 'M1';
      if (tf === 'H1' || tf === 'D1') continue; // broker H1/D1 kept; live ones are built from M1/H1
      const since = ranges[source];
      if (!since) continue;
      const from = this.buckets.nextStart(this.buckets.startOf(since, tf), tf); // first full bucket
      const sources = await this.candles.range(symbol.id, source, from, now);
      const built = this.resampler.all(sources, tf, from, now);
      const to = built.at(-1);
      if (!to) continue;
      await this.candles.replaceRange(
        symbol.id,
        tf,
        from,
        this.buckets.nextStart(to.time, tf),
        built,
      );
      inserted[tf] = built.length;
    }
    this.logger.info({ symbol: symbol.name, inserted }, 'backfill done');
    return { symbolId, inserted };
  }

  /** Closed broker candles with open time after `since`, oldest first (pages back as needed). */
  private async fetchSince(
    symbol: FeedSymbol,
    tf: Timeframe,
    since: Date,
    now: Date,
  ): Promise<OhlcCandle[]> {
    const collected = new Map<number, OhlcCandle>();
    let before: Date | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const batch = await this.gateway.getCandles(
        this.options.feedAccountId,
        symbol.feedSymbol,
        tf,
        {
          limit: PAGE,
          ...(before ? { before } : {}),
        },
      );
      for (const c of batch) {
        if (
          c.time.getTime() > since.getTime() &&
          this.buckets.isClosed(this.buckets.startOf(c.time, tf), tf, now)
        ) {
          collected.set(c.time.getTime(), {
            time: c.time,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: c.tickVolume,
          });
        }
      }
      const oldest = batch[0];
      if (!oldest || batch.length < PAGE || oldest.time.getTime() <= since.getTime()) break;
      before = new Date(oldest.time.getTime() - 1);
    }
    return [...collected.values()].sort((a, b) => a.time.getTime() - b.time.getTime());
  }
}
