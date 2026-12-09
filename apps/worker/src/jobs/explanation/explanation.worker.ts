import {
  BaseWorker,
  EXPLAIN_SIGNAL_JOB,
  explainJobId,
  QUEUE_NAMES,
  type IJobQueue,
  type Logger,
  type WorkerJob,
} from '@app/core';
import { idSchema } from '@app/shared';
import { z } from 'zod';
import type { ISignalListener } from '../analysis/analysis.service.js';
import type { ExplanationOutcome } from './explanation.service.js';

const explainSchema = z.object({ signalId: idSchema });
type ExplainJob = z.output<typeof explainSchema>;

export interface ISignalExplanationHandler {
  explain(signalId: string): Promise<ExplanationOutcome>;
}

/** Explanation queue (F-029): one `explain` job per new signal (job id `explain:<signalId>`). */
export class ExplanationWorker extends BaseWorker<ExplainJob, ExplanationOutcome> {
  readonly queueName = QUEUE_NAMES.EXPLANATION;
  protected override readonly schema = explainSchema;

  constructor(
    logger: Logger,
    private readonly handler: ISignalExplanationHandler,
  ) {
    super(logger);
  }

  protected process(job: WorkerJob<ExplainJob>): Promise<ExplanationOutcome> {
    return this.handler.explain(job.data.signalId);
  }
}

/**
 * Analysis → explanation hand-off. Enqueue errors are logged, not thrown: the
 * signal is already stored, and failing the candle job would not re-queue it.
 */
export class ExplanationScheduler implements ISignalListener {
  constructor(
    private readonly logger: Logger,
    private readonly jobs: IJobQueue,
  ) {}

  async signalCreated(signalId: string): Promise<void> {
    try {
      await this.jobs.enqueue({
        queue: QUEUE_NAMES.EXPLANATION,
        name: EXPLAIN_SIGNAL_JOB,
        data: { signalId },
        jobId: explainJobId(signalId),
      });
    } catch (error) {
      this.logger.error({ err: error, signalId }, 'could not queue signal explanation');
    }
  }
}
