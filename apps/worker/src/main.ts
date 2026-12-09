import 'reflect-metadata';
import { LoggerFactory, QUEUE_NAMES, QueueProducer, SystemClock, WorkerRegistry } from '@app/core';
import { DatabaseClient } from '@app/database';
import { Redis } from 'ioredis';
import { loadWorkerConfig } from './config/worker-env.js';
import { BillingWiring } from './jobs/billing/billing-wiring.js';
import { BILLING_SWEEP_JOB } from './jobs/billing/billing.worker.js';
import { createWorkers } from './jobs/index.js';
import { HEARTBEAT_JOB } from './jobs/system/heartbeat.worker.js';

/** Worker process entry: start enabled workers, schedule the heartbeat, stop gracefully. */
async function main(): Promise<void> {
  const config = loadWorkerConfig();
  const logger = LoggerFactory.create({ level: config.get('LOG_LEVEL'), name: 'worker' });
  // BullMQ workers need maxRetriesPerRequest: null (blocking commands).
  const connection = new Redis(config.get('REDIS_URL'), { maxRetriesPerRequest: null });

  const databaseUrl = config.get('DATABASE_URL');
  const prisma = databaseUrl === undefined ? null : DatabaseClient.create({ url: databaseUrl });
  if (prisma === null) logger.warn('DATABASE_URL not set: billing queue disabled');
  const billingSweeper =
    prisma === null
      ? undefined
      : BillingWiring.sweeper(config, logger, prisma, BillingWiring.gateway(config, logger));

  const registry = new WorkerRegistry(
    createWorkers({
      logger,
      clock: new SystemClock(),
      redis: connection,
      ...(billingSweeper === undefined ? {} : { billingSweeper }),
    }),
    logger,
  );
  const started = registry.startAll(connection, config.get('WORKER_QUEUES'));

  const system = new QueueProducer(QUEUE_NAMES.SYSTEM, connection);
  if (started.includes(QUEUE_NAMES.SYSTEM)) {
    await system.schedule(
      'heartbeat',
      { every: config.get('HEARTBEAT_INTERVAL_MS') },
      { name: HEARTBEAT_JOB, data: {} },
    );
  }

  const billing = new QueueProducer(QUEUE_NAMES.BILLING, connection);
  if (started.includes(QUEUE_NAMES.BILLING)) {
    await billing.schedule(
      'billing-sweep',
      { every: config.get('BILLING_SWEEP_INTERVAL_MS') },
      { name: BILLING_SWEEP_JOB, data: {} },
    );
  }

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'shutting down');
    setTimeout(() => process.exit(1), 30_000).unref();
    void registry
      .stopAll()
      .then(() => Promise.all([system.close(), billing.close()]))
      .then(() => prisma?.$disconnect())
      .then(() => connection.quit())
      .then(() => process.exit(0));
  };
  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
}

main().catch((error: unknown) => {
  // eslint-disable-next-line no-console -- logger may not exist yet (bad config)
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
