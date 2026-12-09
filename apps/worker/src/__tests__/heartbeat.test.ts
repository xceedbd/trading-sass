import { FixedClock, LoggerFactory, ValidationError } from '@app/core';
import { describe, expect, it } from 'vitest';
import {
  HEARTBEAT_KEY,
  HeartbeatWorker,
  type IHeartbeatStore,
} from '../jobs/system/heartbeat.worker.js';
import { loadWorkerConfig } from '../config/worker-env.js';

class MemoryStore implements IHeartbeatStore {
  readonly values = new Map<string, { value: string; ttl: number }>();
  async record(key: string, value: string, ttl: number): Promise<void> {
    this.values.set(key, { value, ttl });
  }
}

const job = (data: unknown) => ({ id: '1', name: 'heartbeat', data, attemptsMade: 0 });

describe('HeartbeatWorker', () => {
  it('records the heartbeat and computes queue lag', async () => {
    const clock = new FixedClock('2026-12-09T12:00:05.000Z');
    const store = new MemoryStore();
    const worker = new HeartbeatWorker(LoggerFactory.silent(), clock, store, 120);
    const result = await worker.handle(job({ sentAt: '2026-12-09T12:00:04.250Z' }));
    expect(result).toEqual({ processedAt: '2026-12-09T12:00:05.000Z', lagMs: 750 });
    expect(store.values.get(HEARTBEAT_KEY)).toEqual({
      value: '2026-12-09T12:00:05.000Z',
      ttl: 120,
    });
  });

  it('accepts scheduler jobs without sentAt', async () => {
    const worker = new HeartbeatWorker(LoggerFactory.silent(), new FixedClock(), new MemoryStore());
    await expect(worker.handle(job({}))).resolves.toMatchObject({ lagMs: null });
  });

  it('rejects invalid data', async () => {
    const worker = new HeartbeatWorker(LoggerFactory.silent(), new FixedClock(), new MemoryStore());
    await expect(worker.handle(job({ sentAt: 'yesterday' }))).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});

describe('worker config', () => {
  it('parses enabled queues and rejects unknown ones', () => {
    const cfg = loadWorkerConfig({
      REDIS_URL: 'redis://x:6379',
      WORKER_QUEUES: 'system, execution',
    });
    expect(cfg.get('WORKER_QUEUES')).toEqual(['system', 'execution']);
    expect(() => loadWorkerConfig({ REDIS_URL: 'redis://x', WORKER_QUEUES: 'nope' })).toThrow(
      /WORKER_QUEUES/,
    );
  });
});
