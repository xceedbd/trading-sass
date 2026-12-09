import { BaseWorker, QUEUE_NAMES, type Logger, type WorkerJob } from '@app/core';
export { BACKTEST_RUN_JOB, backtestJobId } from '@app/core';
import { idSchema } from '@app/shared';
import { z } from 'zod';
import type { BacktestRunOutcome } from './backtest-run.service.js';

const runSchema = z.object({ runId: idSchema });
export type BacktestRunJobData = z.output<typeof runSchema>;

export interface IBacktestExecutor {
  execute(runId: string): Promise<BacktestRunOutcome>;
}

/** Backtest queue (F-027b): runs one stored BacktestRun per job. */
export class BacktestWorker extends BaseWorker<BacktestRunJobData, BacktestRunOutcome> {
  readonly queueName = QUEUE_NAMES.BACKTEST;
  protected override readonly schema = runSchema;

  constructor(
    logger: Logger,
    private readonly executor: IBacktestExecutor,
  ) {
    super(logger);
  }

  protected process(job: WorkerJob<BacktestRunJobData>): Promise<BacktestRunOutcome> {
    return this.executor.execute(job.data.runId);
  }
}
