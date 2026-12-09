import { Worker, type ConnectionOptions, type JobsOptions } from 'bullmq';
import type { z } from 'zod';
import type { Logger } from '../logger/index.js';
import { ValidationPipe } from '../http/validation-pipe.js';

/** Minimal job shape, so `handle` can be unit-tested without Redis. */
export interface WorkerJob<TData = unknown> {
  id?: string | undefined;
  name: string;
  data: TData;
  attemptsMade: number;
}

/**
 * Default options for producers: retries with exponential backoff.
 * Producers must also set a deterministic `jobId` for anything that places
 * orders or touches billing, so a retried enqueue is a no-op (§4.10).
 */
export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 1_000 },
  removeOnComplete: 1_000,
  removeOnFail: 5_000,
};

/** What the registry needs from any worker, regardless of its job type. */
export interface IManagedWorker {
  readonly queueName: string;
  readonly isRunning: boolean;
  /** Returns the underlying BullMQ worker (opaque to the registry). */
  start(connection: ConnectionOptions): unknown;
  stop(): Promise<void>;
}

/**
 * Base for BullMQ workers. Subclasses set `queueName`, optionally a zod
 * `schema` for the job data, and implement `process`.
 */
export abstract class BaseWorker<TData, TResult = void> implements IManagedWorker {
  abstract readonly queueName: string;
  protected readonly concurrency: number = 1;
  /** Queue-wide rate limit (e.g. a provider's messages per second). */
  protected readonly limiter: { max: number; duration: number } | undefined = undefined;
  /** When set, job data is validated before `process` runs. */
  protected readonly schema: z.ZodType<TData> | undefined = undefined;

  protected readonly logger: Logger;
  private worker: Worker | undefined;

  protected constructor(logger: Logger) {
    this.logger = logger.child({ worker: new.target.name });
  }

  protected abstract process(job: WorkerJob<TData>): Promise<TResult>;

  /** Validates, runs and logs one job. Errors are re-thrown so BullMQ retries. */
  async handle(job: WorkerJob): Promise<TResult> {
    const startedAt = performance.now();
    const meta = {
      queue: this.queueName,
      jobId: job.id,
      jobName: job.name,
      attempt: job.attemptsMade + 1,
    };
    try {
      const data = this.schema ? ValidationPipe.parse(this.schema, job.data) : (job.data as TData);
      const result = await this.process({ ...job, data });
      this.logger.info({ ...meta, ms: Math.round(performance.now() - startedAt) }, 'job completed');
      return result;
    } catch (error) {
      this.logger.error({ ...meta, err: error }, 'job failed');
      throw error;
    }
  }

  start(connection: ConnectionOptions): Worker {
    if (this.worker !== undefined) return this.worker;
    this.worker = new Worker(this.queueName, (job) => this.handle(job), {
      connection,
      concurrency: this.concurrency,
      ...(this.limiter === undefined ? {} : { limiter: this.limiter }),
    });
    this.worker.on('error', (err) => {
      this.logger.error({ err, queue: this.queueName }, 'worker error');
    });
    return this.worker;
  }

  /** Graceful shutdown: waits for running jobs to finish. */
  async stop(): Promise<void> {
    if (this.worker === undefined) return;
    await this.worker.close();
    this.worker = undefined;
  }

  get isRunning(): boolean {
    return this.worker !== undefined;
  }
}
