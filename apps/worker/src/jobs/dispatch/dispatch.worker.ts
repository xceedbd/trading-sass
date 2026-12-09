import {
  BaseWorker,
  DISPATCH_SIGNAL_JOB,
  dispatchJobId,
  QUEUE_NAMES,
  type IJobQueue,
  type Logger,
  type WorkerJob,
} from '@app/core';
import { idSchema } from '@app/shared';
import { z } from 'zod';
import type { ISignalListener } from '../analysis/analysis.service.js';
import type { DispatchOutcome } from './signal-dispatcher.js';

const dispatchSchema = z.object({ signalId: idSchema });
type DispatchJob = z.output<typeof dispatchSchema>;

export interface ISignalDispatch {
  dispatch(signalId: string): Promise<DispatchOutcome>;
}

/** Signal-dispatch queue (F-032): one `dispatch` job per new signal (`dispatch:<signalId>`). */
export class SignalDispatchWorker extends BaseWorker<DispatchJob, DispatchOutcome> {
  readonly queueName = QUEUE_NAMES.SIGNAL_DISPATCH;
  protected override readonly schema = dispatchSchema;

  constructor(
    logger: Logger,
    private readonly dispatcher: ISignalDispatch,
  ) {
    super(logger);
  }

  protected process(job: WorkerJob<DispatchJob>): Promise<DispatchOutcome> {
    return this.dispatcher.dispatch(job.data.signalId);
  }
}

/**
 * Analysis → dispatch hand-off. Runs right away (not after the AI text): a
 * signal is time sensitive, the explanation follows on the signal page.
 */
export class DispatchScheduler implements ISignalListener {
  constructor(
    private readonly logger: Logger,
    private readonly jobs: IJobQueue,
  ) {}

  async signalCreated(signalId: string): Promise<void> {
    try {
      await this.jobs.enqueue({
        queue: QUEUE_NAMES.SIGNAL_DISPATCH,
        name: DISPATCH_SIGNAL_JOB,
        data: { signalId },
        jobId: dispatchJobId(signalId),
      });
    } catch (error) {
      this.logger.error({ err: error, signalId }, 'could not queue signal dispatch');
    }
  }
}

/** Tells several listeners about each new signal (dispatch + explanation). */
export class SignalListeners implements ISignalListener {
  private readonly listeners: ISignalListener[];

  constructor(listeners: ISignalListener[]) {
    this.listeners = listeners;
  }

  async signalCreated(signalId: string): Promise<void> {
    for (const listener of this.listeners) await listener.signalCreated(signalId);
  }
}
