import { Queue, type ConnectionOptions } from 'bullmq';
import { ALL_QUEUE_NAMES, type QueueName } from './queues.js';

export interface QueueCounts {
  queue: QueueName;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
}

/** A failed job without its data (payloads may hold ids or text we don't show). */
export interface FailedJobInfo {
  id: string;
  name: string;
  reason: string;
  attempts: number;
  failedAt: string | null;
}

/** Read-only view of the BullMQ queues for the admin dashboard (F-040). */
export interface IQueueMonitor {
  counts(): Promise<QueueCounts[]>;
  /** Newest failed jobs of one queue. */
  failed(queue: QueueName, limit: number): Promise<FailedJobInfo[]>;
}

const REASON_MAX = 300;

export class BullQueueMonitor implements IQueueMonitor {
  private readonly queues = new Map<QueueName, Queue>();

  constructor(private readonly connection: ConnectionOptions) {}

  async counts(): Promise<QueueCounts[]> {
    return Promise.all(
      ALL_QUEUE_NAMES.map(async (queue) => {
        const c = await this.queue(queue).getJobCounts('waiting', 'active', 'delayed', 'failed');
        return {
          queue,
          waiting: c['waiting'] ?? 0,
          active: c['active'] ?? 0,
          delayed: c['delayed'] ?? 0,
          failed: c['failed'] ?? 0,
        };
      }),
    );
  }

  async failed(queue: QueueName, limit: number): Promise<FailedJobInfo[]> {
    const jobs = await this.queue(queue).getFailed(0, Math.max(1, limit) - 1);
    return jobs.map((j) => ({
      id: j.id ?? '',
      name: j.name,
      reason: j.failedReason.slice(0, REASON_MAX),
      attempts: j.attemptsMade,
      failedAt: j.finishedOn === undefined ? null : new Date(j.finishedOn).toISOString(),
    }));
  }

  async close(): Promise<void> {
    await Promise.all([...this.queues.values()].map((q) => q.close()));
  }

  private queue(name: QueueName): Queue {
    let q = this.queues.get(name);
    if (q === undefined) {
      q = new Queue(name, { connection: this.connection });
      this.queues.set(name, q);
    }
    return q;
  }
}

/** Without Redis (and in tests): nothing queued, nothing failed. */
export class StaticQueueMonitor implements IQueueMonitor {
  constructor(
    private readonly data: {
      counts?: QueueCounts[];
      failed?: Partial<Record<QueueName, FailedJobInfo[]>>;
    } = {},
  ) {}

  counts(): Promise<QueueCounts[]> {
    return Promise.resolve(
      this.data.counts ??
        ALL_QUEUE_NAMES.map((queue) => ({ queue, waiting: 0, active: 0, delayed: 0, failed: 0 })),
    );
  }

  failed(queue: QueueName, limit: number): Promise<FailedJobInfo[]> {
    return Promise.resolve((this.data.failed?.[queue] ?? []).slice(0, limit));
  }
}
