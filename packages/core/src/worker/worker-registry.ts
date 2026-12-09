import type { ConnectionOptions } from 'bullmq';
import { AppError } from '../errors/index.js';
import type { Logger } from '../logger/index.js';
import type { IManagedWorker } from './base-worker.js';

/** Owns the process's workers: start the enabled ones, stop all on shutdown. */
export class WorkerRegistry {
  private readonly workers: readonly IManagedWorker[];

  constructor(
    workers: readonly IManagedWorker[],
    private readonly logger: Logger,
  ) {
    const seen = new Set<string>();
    for (const worker of workers) {
      if (seen.has(worker.queueName)) {
        throw new AppError(`Two workers for queue ${worker.queueName}`, 500, {
          code: 'DUPLICATE_WORKER',
        });
      }
      seen.add(worker.queueName);
    }
    this.workers = workers;
  }

  get queueNames(): string[] {
    return this.workers.map((w) => w.queueName);
  }

  /** Starts workers whose queue is in `enabled` (all when empty). Returns started queue names. */
  startAll(connection: ConnectionOptions, enabled: readonly string[] = []): string[] {
    const unknown = enabled.filter((q) => !this.queueNames.includes(q));
    if (unknown.length > 0) {
      throw new AppError(`Unknown queues: ${unknown.join(', ')}`, 500, { code: 'UNKNOWN_QUEUE' });
    }
    const selected = this.workers.filter(
      (w) => enabled.length === 0 || enabled.includes(w.queueName),
    );
    for (const worker of selected) worker.start(connection);
    const names = selected.map((w) => w.queueName);
    this.logger.info({ queues: names }, 'workers started');
    return names;
  }

  /** Graceful: waits for running jobs. */
  async stopAll(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.stop()));
    this.logger.info('workers stopped');
  }
}
