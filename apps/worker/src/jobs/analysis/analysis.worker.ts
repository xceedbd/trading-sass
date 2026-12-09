import { BaseWorker, QUEUE_NAMES, type Logger, type WorkerJob } from '@app/core';
import { idSchema, TIMEFRAMES } from '@app/shared';
import { z } from 'zod';
import type { AnalysisResult, CandleClosed } from './analysis.service.js';

const candleClosedSchema = z.object({
  symbolId: idSchema,
  timeframe: z.enum(TIMEFRAMES),
  time: z.iso.datetime({ offset: true }).transform((s) => new Date(s)),
});
type CandleClosedJob = z.output<typeof candleClosedSchema>;

export interface ICandleClosedHandler {
  onCandleClosed(event: CandleClosed): Promise<AnalysisResult>;
}

/**
 * Analysis queue (F-028): one `candle.closed` job per closed candle (job id
 * `candle:<symbol>:<tf>:<ms>` from the market-data worker) → signal
 * lifecycle tracking + style pipelines. Concurrency 1 keeps a symbol's
 * candles in order.
 */
export class AnalysisWorker extends BaseWorker<CandleClosedJob, AnalysisResult> {
  readonly queueName = QUEUE_NAMES.ANALYSIS;
  protected override readonly schema = candleClosedSchema;

  constructor(
    logger: Logger,
    private readonly handler: ICandleClosedHandler,
  ) {
    super(logger);
  }

  protected process(job: WorkerJob<CandleClosedJob>): Promise<AnalysisResult> {
    return this.handler.onCandleClosed(job.data);
  }
}
