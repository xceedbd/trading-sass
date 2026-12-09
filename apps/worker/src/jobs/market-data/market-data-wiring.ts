import { MetaApiGateway } from '@app/broker-gateway';
import { QUEUE_NAMES, QueueProducer, type Logger } from '@app/core';
import type { PrismaClient } from '@app/database';
import {
  CandleCloser,
  CandleRepository,
  FeedSymbolRepository,
  MarketFeedService,
  TimeBuckets,
  type CandleClosedEvent,
  type ICandleClosedPublisher,
} from '@app/market-data';
import type { ConnectionOptions } from 'bullmq';
import type { WorkerConfig } from '../../config/worker-env.js';
import { MARKET_BACKFILL_JOB, type IBackfillScheduler } from './market-data.worker.js';

export const CANDLE_CLOSED_JOB = 'candle.closed';

/** Puts one `candle.closed` job per closed candle on the analysis queue (idempotent ids). */
export class QueueCandleClosedPublisher implements ICandleClosedPublisher {
  constructor(private readonly analysis: QueueProducer) {}

  async publish(events: readonly CandleClosedEvent[]): Promise<void> {
    for (const e of events) {
      await this.analysis.enqueue(
        CANDLE_CLOSED_JOB,
        { symbolId: e.symbolId, timeframe: e.timeframe, time: e.time.toISOString() },
        { jobId: `candle:${e.symbolId}:${e.timeframe}:${String(e.time.getTime())}` },
      );
    }
  }
}

export class QueueBackfillScheduler implements IBackfillScheduler {
  constructor(private readonly marketData: QueueProducer) {}

  async requestBackfill(symbolId: string): Promise<void> {
    await this.marketData.enqueue(
      MARKET_BACKFILL_JOB,
      { symbolId },
      { jobId: `backfill:${symbolId}` },
    );
  }
}

/** Market data runs only with the database, a MetaApi token and the feed account id. */
export class MarketDataWiring {
  static isConfigured(config: WorkerConfig): boolean {
    return (
      config.get('METAAPI_TOKEN') !== undefined &&
      config.get('METAAPI_FEED_ACCOUNT_ID') !== undefined
    );
  }

  static feed(
    config: WorkerConfig,
    logger: Logger,
    prisma: PrismaClient,
    connection: ConnectionOptions,
  ): MarketFeedService {
    const token = config.get('METAAPI_TOKEN');
    const feedAccountId = config.get('METAAPI_FEED_ACCOUNT_ID');
    if (token === undefined || feedAccountId === undefined)
      throw new Error('Market data is not configured');
    const buckets = new TimeBuckets({
      offsetMinutes: config.get('FEED_SERVER_OFFSET_MINUTES'),
      weekStartDay: 0,
    });
    const candles = new CandleRepository(prisma);
    return new MarketFeedService(
      logger,
      new MetaApiGateway(logger, { token }),
      new FeedSymbolRepository(prisma),
      candles,
      new CandleCloser(candles, buckets),
      new QueueCandleClosedPublisher(new QueueProducer(QUEUE_NAMES.ANALYSIS, connection)),
      {
        feedAccountId,
        backfillDays: {
          M1: config.get('BACKFILL_M1_DAYS'),
          H1: config.get('BACKFILL_H1_DAYS'),
          D1: config.get('BACKFILL_D1_DAYS'),
        },
      },
      buckets,
    );
  }
}
