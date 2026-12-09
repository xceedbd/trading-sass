import { BaseWorker, QUEUE_NAMES, type IClock, type Logger, type WorkerJob } from '@app/core';
import type { BackfillResult, PollResult } from '@app/market-data';
import { z } from 'zod';

export const MARKET_POLL_JOB = 'poll';
export const MARKET_BACKFILL_JOB = 'backfill';

const jobSchema = z.object({ symbolId: z.string().min(1).optional() });
export type MarketDataJob = z.output<typeof jobSchema>;

/** What the worker needs from the market data domain (MarketFeedService in production). */
export interface IMarketFeed {
  poll(now: Date): Promise<PollResult>;
  backfill(symbolId: string, now: Date): Promise<BackfillResult>;
}

/** Schedules a backfill for a symbol (deterministic job id, so it is queued once). */
export interface IBackfillScheduler {
  requestBackfill(symbolId: string): Promise<void>;
}

/**
 * Market-data queue (F-019): `poll` (scheduled) ingests closed M1 candles and
 * closes higher timeframes; symbols with no candles get a `backfill` job.
 */
export class MarketDataWorker extends BaseWorker<MarketDataJob, PollResult | BackfillResult> {
  readonly queueName = QUEUE_NAMES.MARKET_DATA;
  protected override readonly schema = jobSchema;

  constructor(
    logger: Logger,
    private readonly clock: IClock,
    private readonly feed: IMarketFeed,
    private readonly scheduler: IBackfillScheduler,
  ) {
    super(logger);
  }

  protected async process(job: WorkerJob<MarketDataJob>): Promise<PollResult | BackfillResult> {
    if (job.name === MARKET_BACKFILL_JOB) {
      if (job.data.symbolId === undefined) throw new Error('backfill job needs symbolId');
      return this.feed.backfill(job.data.symbolId, this.clock.now());
    }
    const result = await this.feed.poll(this.clock.now());
    for (const symbolId of result.needsBackfill) await this.scheduler.requestBackfill(symbolId);
    if (result.newM1 > 0 || result.failed > 0) this.logger.info(result, 'market data poll');
    return result;
  }
}
