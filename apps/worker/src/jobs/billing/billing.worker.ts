import type { SweepResult } from '@app/billing';
import { BaseWorker, QUEUE_NAMES, type IClock, type Logger, type WorkerJob } from '@app/core';
import { z } from 'zod';

export const BILLING_SWEEP_JOB = 'sweep';

const sweepSchema = z.object({});
export type SweepJob = z.output<typeof sweepSchema>;

/** What the worker needs from the billing domain (SubscriptionSweeper in production). */
export interface ISubscriptionSweeper {
  sweep(now: Date): Promise<SweepResult>;
}

/**
 * Billing queue (F-015): moves subscriptions ACTIVE -> GRACE -> EXPIRED and issues
 * renewal invoices. Scheduled every BILLING_SWEEP_INTERVAL_MS; safe to retry or overlap.
 */
export class BillingWorker extends BaseWorker<SweepJob, SweepResult> {
  readonly queueName = QUEUE_NAMES.BILLING;
  protected override readonly schema = sweepSchema;

  constructor(
    logger: Logger,
    private readonly clock: IClock,
    private readonly sweeper: ISubscriptionSweeper,
  ) {
    super(logger);
  }

  protected async process(_job: WorkerJob<SweepJob>): Promise<SweepResult> {
    const result = await this.sweeper.sweep(this.clock.now());
    this.logger.info(result, 'billing sweep');
    return result;
  }
}
