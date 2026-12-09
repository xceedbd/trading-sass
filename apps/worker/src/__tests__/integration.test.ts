import { FixedClock, LoggerFactory, QUEUE_NAMES, QueueProducer, WorkerRegistry } from '@app/core';
import { QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorkers } from '../jobs/index.js';
import { HEARTBEAT_JOB, HEARTBEAT_KEY } from '../jobs/system/heartbeat.worker.js';

const redisUrl = process.env['TEST_REDIS_URL'];

describe.runIf(Boolean(redisUrl))('worker pipeline with real Redis', () => {
  let connection: Redis;
  let registry: WorkerRegistry;
  let producer: QueueProducer;
  let events: QueueEvents;

  beforeAll(async () => {
    connection = new Redis(redisUrl ?? '', { maxRetriesPerRequest: null });
    const logger = LoggerFactory.silent();
    registry = new WorkerRegistry(
      createWorkers({ logger, clock: new FixedClock('2026-12-09T12:00:00Z'), redis: connection }),
      logger,
    );
    registry.startAll(connection, [QUEUE_NAMES.SYSTEM]);
    producer = new QueueProducer(QUEUE_NAMES.SYSTEM, connection);
    events = new QueueEvents(QUEUE_NAMES.SYSTEM, { connection: { url: redisUrl ?? '' } });
    await events.waitUntilReady();
  });

  afterAll(async () => {
    await registry.stopAll();
    await producer.raw.obliterate({ force: true });
    await producer.close();
    await events.close();
    await connection.quit();
  });

  it('processes a sample job end to end', async () => {
    const job = await producer.enqueue(HEARTBEAT_JOB, { sentAt: '2026-12-09T11:59:59.000Z' });
    const result = await job.waitUntilFinished(events, 10_000);
    expect(result).toEqual({ processedAt: '2026-12-09T12:00:00.000Z', lagMs: 1000 });
    expect(await connection.get(HEARTBEAT_KEY)).toBe('2026-12-09T12:00:00.000Z');
  });

  it('deduplicates jobs with the same id (idempotent producers)', async () => {
    const id = `acc-1:sig-${String(Date.now())}`;
    const a = await producer.enqueue(HEARTBEAT_JOB, {}, { jobId: id });
    const b = await producer.enqueue(HEARTBEAT_JOB, {}, { jobId: id });
    expect(a.id).toBe(b.id);
    expect(a.id).toBe(QueueProducer.toJobId(id));
  });
});
