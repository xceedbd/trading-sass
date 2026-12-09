import { BaseWorker, QUEUE_NAMES, type Logger, type WorkerJob } from '@app/core';
import { z } from 'zod';
import type { SweepResult } from './trade-manager.js';

export const TRADE_SYNC_JOB = 'sync';

const syncSchema = z.object({});
type SyncJob = z.output<typeof syncSchema>;

export interface ITradeSweeper {
  sweep(): Promise<SweepResult>;
}

/**
 * Trade management queue (F-038): scheduled every TRADE_SYNC_INTERVAL_MS.
 * One sweep at a time per process; overlapping sweeps are safe because every
 * status change (and the partial close) is claimed with a compare-and-set.
 */
export class TradeManagementWorker extends BaseWorker<SyncJob, SweepResult> {
  readonly queueName = QUEUE_NAMES.TRADE_MANAGEMENT;
  protected override readonly schema = syncSchema;

  constructor(
    logger: Logger,
    private readonly sweeper: ITradeSweeper,
  ) {
    super(logger);
  }

  protected async process(_job: WorkerJob<SyncJob>): Promise<SweepResult> {
    const result = await this.sweeper.sweep();
    if (result.accounts > 0) this.logger.info(result, 'trade sync');
    return result;
  }
}
