import type { ConnectionOptions } from 'bullmq';
import { describe, expect, it } from 'vitest';
import {
  ALL_QUEUE_NAMES,
  LoggerFactory,
  QueueProducer,
  WorkerRegistry,
  type IManagedWorker,
} from '../index.js';

class FakeWorker implements IManagedWorker {
  isRunning = false;
  constructor(readonly queueName: string) {}
  start(_c: ConnectionOptions): void {
    this.isRunning = true;
  }
  async stop(): Promise<void> {
    this.isRunning = false;
  }
}

const conn = {} as ConnectionOptions;

describe('QueueProducer.toJobId', () => {
  it('makes ids BullMQ accepts', () => {
    expect(QueueProducer.toJobId('acc1:sig2')).toBe('acc1__sig2');
    expect(QueueProducer.toJobId('12345')).toBe('id-12345');
    expect(QueueProducer.toJobId('abc-1')).toBe('abc-1');
  });

  it('has unique queue names', () => {
    expect(new Set(ALL_QUEUE_NAMES).size).toBe(ALL_QUEUE_NAMES.length);
  });
});

describe('WorkerRegistry', () => {
  const logger = LoggerFactory.silent();

  it('starts all workers when no filter is given and stops them', async () => {
    const workers = [new FakeWorker('system'), new FakeWorker('execution')];
    const registry = new WorkerRegistry(workers, logger);
    expect(registry.startAll(conn)).toEqual(['system', 'execution']);
    expect(workers.every((w) => w.isRunning)).toBe(true);
    await registry.stopAll();
    expect(workers.some((w) => w.isRunning)).toBe(false);
  });

  it('starts only enabled queues', () => {
    const workers = [new FakeWorker('system'), new FakeWorker('execution')];
    expect(new WorkerRegistry(workers, logger).startAll(conn, ['execution'])).toEqual([
      'execution',
    ]);
    expect(workers[0]!.isRunning).toBe(false);
  });

  it('rejects duplicates and unknown queues', () => {
    expect(() => new WorkerRegistry([new FakeWorker('a'), new FakeWorker('a')], logger)).toThrow(
      /Two workers/,
    );
    expect(() => new WorkerRegistry([new FakeWorker('a')], logger).startAll(conn, ['b'])).toThrow(
      /Unknown queues/,
    );
  });
});
