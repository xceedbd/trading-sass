import {
  BaseWorker,
  HEARTBEAT_KEY,
  QUEUE_NAMES,
  type IClock,
  type Logger,
  type WorkerJob,
} from '@app/core';
import { z } from 'zod';

export const HEARTBEAT_JOB = 'heartbeat';
export { HEARTBEAT_KEY };

const heartbeatSchema = z.object({ sentAt: z.iso.datetime().optional() });
export type HeartbeatJob = z.output<typeof heartbeatSchema>;

/** Where the last heartbeat is recorded (Redis in production). */
export interface IHeartbeatStore {
  record(key: string, isoTime: string, ttlSeconds: number): Promise<void>;
}

export interface HeartbeatResult {
  processedAt: string;
  /** Queue delay in ms (null for scheduler jobs without `sentAt`). */
  lagMs: number | null;
}

/**
 * Sample/system job: proves the worker pipeline end to end and records a
 * heartbeat that monitoring (F-043) can alert on when it goes stale.
 */
export class HeartbeatWorker extends BaseWorker<HeartbeatJob, HeartbeatResult> {
  readonly queueName = QUEUE_NAMES.SYSTEM;
  protected override readonly schema = heartbeatSchema;

  constructor(
    logger: Logger,
    private readonly clock: IClock,
    private readonly store: IHeartbeatStore,
    private readonly ttlSeconds = 300,
  ) {
    super(logger);
  }

  protected async process(job: WorkerJob<HeartbeatJob>): Promise<HeartbeatResult> {
    const now = this.clock.now();
    await this.store.record(HEARTBEAT_KEY, now.toISOString(), this.ttlSeconds);
    const lagMs =
      job.data.sentAt === undefined ? null : now.getTime() - Date.parse(job.data.sentAt);
    return { processedAt: now.toISOString(), lagMs };
  }
}
