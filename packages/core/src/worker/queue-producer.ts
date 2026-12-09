import { Queue, type ConnectionOptions, type Job, type JobsOptions } from 'bullmq';
import { DEFAULT_JOB_OPTIONS } from './base-worker.js';
import type { QueueName } from './queues.js';

export interface EnqueueOptions extends Omit<JobsOptions, 'jobId'> {
  /**
   * Deterministic id (e.g. `${brokerAccountId}:${signalId}`). A second enqueue
   * with the same id is ignored by BullMQ, which makes producers idempotent.
   */
  jobId?: string;
}

/** Adds jobs to one queue with the platform's default retry options. */
export class QueueProducer<TData = unknown> {
  private readonly queue: Queue;

  constructor(
    readonly name: QueueName,
    connection: ConnectionOptions,
  ) {
    this.queue = new Queue(name, { connection, defaultJobOptions: DEFAULT_JOB_OPTIONS });
  }

  /** BullMQ rejects ids containing `:` or made only of digits. */
  static toJobId(raw: string): string {
    const cleaned = raw.replaceAll(':', '__');
    return /^\d+$/.test(cleaned) ? `id-${cleaned}` : cleaned;
  }

  async enqueue(jobName: string, data: TData, options: EnqueueOptions = {}): Promise<Job> {
    const { jobId, ...rest } = options;
    return this.queue.add(jobName, data, {
      ...rest,
      ...(jobId === undefined ? {} : { jobId: QueueProducer.toJobId(jobId) }),
    });
  }

  /** Repeating job (cron pattern or fixed interval), created or updated by id. */
  async schedule(
    schedulerId: string,
    repeat: { every: number } | { pattern: string },
    job: { name: string; data: TData },
  ): Promise<void> {
    await this.queue.upsertJobScheduler(schedulerId, repeat, job);
  }

  get raw(): Queue {
    return this.queue;
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
}
