import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  BaseWorker,
  DEFAULT_JOB_OPTIONS,
  ValidationError,
  type Logger,
  type WorkerJob,
} from '../index.js';
import { captureLogger } from './helpers.js';

const schema = z.object({ signalId: z.string(), accountId: z.string() });
type ExecuteJob = z.output<typeof schema>;

class ExecuteWorker extends BaseWorker<ExecuteJob, string> {
  readonly queueName = 'execution';
  protected override readonly schema = schema;
  fail = false;

  constructor(logger: Logger) {
    super(logger);
  }

  protected async process(job: WorkerJob<ExecuteJob>): Promise<string> {
    await Promise.resolve();
    if (this.fail) throw new Error('broker rejected');
    return `${job.data.accountId}:${job.data.signalId}`;
  }
}

const job = (data: unknown): WorkerJob => ({ id: 'j1', name: 'execute', data, attemptsMade: 0 });

describe('BaseWorker', () => {
  it('validates data, runs process and logs completion', async () => {
    const { logger, lines } = captureLogger();
    const worker = new ExecuteWorker(logger);
    await expect(worker.handle(job({ signalId: 's1', accountId: 'a1' }))).resolves.toBe('a1:s1');
    const done = lines().find((l) => l['msg'] === 'job completed');
    expect(done).toMatchObject({
      queue: 'execution',
      jobId: 'j1',
      attempt: 1,
      worker: 'ExecuteWorker',
    });
    expect(worker.isRunning).toBe(false);
  });

  it('rejects invalid job data', async () => {
    const worker = new ExecuteWorker(captureLogger().logger);
    await expect(worker.handle(job({ signalId: 1 }))).rejects.toBeInstanceOf(ValidationError);
  });

  it('logs and rethrows failures so BullMQ retries', async () => {
    const { logger, lines } = captureLogger();
    const worker = new ExecuteWorker(logger);
    worker.fail = true;
    await expect(worker.handle(job({ signalId: 's1', accountId: 'a1' }))).rejects.toThrow(
      'broker rejected',
    );
    expect(lines().some((l) => l['msg'] === 'job failed')).toBe(true);
  });

  it('has retrying default job options', () => {
    expect(DEFAULT_JOB_OPTIONS.attempts).toBeGreaterThan(1);
    expect(DEFAULT_JOB_OPTIONS.backoff).toEqual({ type: 'exponential', delay: 1000 });
  });
});
