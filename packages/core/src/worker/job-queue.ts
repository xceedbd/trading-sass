import type { ConnectionOptions } from 'bullmq';
import { QueueProducer, type EnqueueOptions } from './queue-producer.js';
import type { QueueName } from './queues.js';

/** A job to put on a queue; `jobId` makes the enqueue idempotent. */
export interface QueuedJob {
  queue: QueueName;
  name: string;
  data: unknown;
  jobId?: string;
}

/**
 * Lets API services start background work without knowing BullMQ
 * (`TOKENS.JobQueue`). Production: `BullJobQueue`; tests: `RecordingJobQueue`.
 */
export interface IJobQueue {
  enqueue(job: QueuedJob): Promise<void>;
}

/** BullMQ-backed job queue: one producer per queue, created on first use. */
export class BullJobQueue implements IJobQueue {
  private readonly producers = new Map<QueueName, QueueProducer>();

  constructor(private readonly connection: ConnectionOptions) {}

  async enqueue({ queue, name, data, jobId }: QueuedJob): Promise<void> {
    let producer = this.producers.get(queue);
    if (!producer) {
      producer = new QueueProducer(queue, this.connection);
      this.producers.set(queue, producer);
    }
    const options: EnqueueOptions = jobId === undefined ? {} : { jobId };
    await producer.enqueue(name, data, options);
  }

  async close(): Promise<void> {
    await Promise.all([...this.producers.values()].map((p) => p.close()));
  }
}

/** Test double: keeps the jobs; a second job with the same id is ignored, like BullMQ. */
export class RecordingJobQueue implements IJobQueue {
  readonly jobs: QueuedJob[] = [];

  enqueue(job: QueuedJob): Promise<void> {
    const duplicate =
      job.jobId !== undefined &&
      this.jobs.some((j) => j.queue === job.queue && j.jobId === job.jobId);
    if (!duplicate) this.jobs.push(job);
    return Promise.resolve();
  }
}

/** Used when no Redis is configured: every enqueue fails loudly. */
export class NoJobQueue implements IJobQueue {
  enqueue(job: QueuedJob): Promise<void> {
    return Promise.reject(new Error(`Job queue is not configured (queue ${job.queue})`));
  }
}
