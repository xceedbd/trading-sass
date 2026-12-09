import {
  BaseWorker,
  EXECUTE_SIGNAL_JOB,
  executionJobId,
  QUEUE_NAMES,
  type IJobQueue,
  type Logger,
  type WorkerJob,
} from '@app/core';
import { idSchema } from '@app/shared';
import { z } from 'zod';
import type { ExecutionOutcome } from './auto-trader.js';
import type { ExecutionRepository } from './execution.repository.js';

const executeSchema = z.object({ brokerAccountId: idSchema, signalId: idSchema });
type ExecuteJob = z.output<typeof executeSchema>;

export interface IAutoTrader {
  execute(brokerAccountId: string, signalId: string): Promise<ExecutionOutcome>;
}

/** Execution queue (F-037): one job per (auto-trading account, signal). */
export class ExecutionWorker extends BaseWorker<ExecuteJob, ExecutionOutcome> {
  readonly queueName = QUEUE_NAMES.EXECUTION;
  protected override readonly schema = executeSchema;

  constructor(
    logger: Logger,
    private readonly trader: IAutoTrader,
  ) {
    super(logger);
  }

  protected async process(job: WorkerJob<ExecuteJob>): Promise<ExecutionOutcome> {
    const outcome = await this.trader.execute(job.data.brokerAccountId, job.data.signalId);
    this.logger.info({ ...job.data, outcome }, 'auto execution finished');
    return outcome;
  }
}

export interface IAutoTradeScheduler {
  schedule(signalId: string, userIds: readonly string[]): Promise<number>;
}

/**
 * Dispatch → execution hand-off: one job per auto-trading account of the
 * entitled users, with a deterministic id so the same pair is queued once.
 */
export class AutoTradeScheduler implements IAutoTradeScheduler {
  constructor(
    private readonly repo: ExecutionRepository,
    private readonly jobs: IJobQueue,
  ) {}

  async schedule(signalId: string, userIds: readonly string[]): Promise<number> {
    const accounts = await this.repo.autoAccountsFor(userIds);
    for (const { id } of accounts) {
      await this.jobs.enqueue({
        queue: QUEUE_NAMES.EXECUTION,
        name: EXECUTE_SIGNAL_JOB,
        data: { brokerAccountId: id, signalId },
        jobId: executionJobId(id, signalId),
      });
    }
    return accounts.length;
  }
}
